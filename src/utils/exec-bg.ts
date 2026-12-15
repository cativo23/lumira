import { spawn } from 'node:child_process';

/**
 * Background command execution helper for the Custom Command widget (#143).
 *
 * Design constraints:
 * - `child_process.spawn` only (no shell strings) — argv form prevents shell
 *   injection at the lumira boundary.
 * - `detached: true` so we own a process group and can `process.kill(-pid, ...)`
 *   on timeout / byte cap — kills any grandchildren the command spawned.
 * - Curated minimum env by default; user env merges on top. Prevents leaking
 *   arbitrary parent vars (NODE_OPTIONS, AWS_*, etc.) into user commands.
 * - Stdout streaming with hard byte cap; the moment we cross `maxBytes` we
 *   group-kill so a runaway `cat /dev/urandom` doesn't OOM the renderer.
 * - Never throws. The renderer must NEVER crash because a user command did.
 */

export interface ExecBgInput {
  /** argv form, length >= 1. command[0] = executable, rest = args. */
  command: string[];
  /** ms wall-clock cap (already clamped by config layer to <= 2000). */
  timeoutMs: number;
  /** stdout byte cap (already clamped by config layer to <= 4096). */
  maxBytes: number;
  /** Optional env merged on top of the curated minimum. */
  env?: Record<string, string>;
  /** Optional cwd; defaults to process.cwd(). */
  cwd?: string;
  /** Optional stdin string (lumira JSON envelope, etc.). */
  stdin?: string;
}

export type ExecBgResult =
  | { kind: 'ok'; stdout: string; truncated: boolean; exitCode: 0; durationMs: number }
  | { kind: 'nonzero'; stdout: string; stderr: string; exitCode: number; durationMs: number }
  | { kind: 'timeout'; stdout: string; durationMs: number }
  | { kind: 'spawn-error'; message: string; durationMs: number };

/** Pass-through env keys that should remain available to user commands. */
const CURATED_ENV_KEYS = ['PATH', 'HOME', 'USER', 'LANG', 'LC_ALL', 'TZ', 'TERM'] as const;

/** Grace window between SIGTERM and SIGKILL when force-killing on timeout. */
const SIGKILL_GRACE_MS = 200;

/**
 * After SIGKILL, how long to wait for `close` before settling anyway. A
 * descendant that escaped the process group (setsid) can hold the stdio pipes
 * open indefinitely, and `close` only fires once they are all closed.
 */
const FORCE_SETTLE_MS = 50;

/**
 * After the direct child has exited, how long to wait for its pipes to drain
 * and `close` to fire. Past that a descendant is holding them, and we settle
 * with the exit code we already have.
 */
const EXIT_DRAIN_MS = 100;

/** Conventional exit status of a process that handled our SIGTERM: 128 + 15. */
const SIGTERM_EXIT = 143;

/** Max stderr we retain — keep it small; renderer only shows tail. */
const STDERR_CAP_BYTES = 1024;

function buildEnv(userEnv: Record<string, string> | undefined): NodeJS.ProcessEnv {
  const out: Record<string, string> = {};
  for (const key of CURATED_ENV_KEYS) {
    const v = process.env[key];
    if (typeof v === 'string') out[key] = v;
  }
  if (userEnv) {
    for (const [k, v] of Object.entries(userEnv)) {
      if (typeof k === 'string' && k.length > 0 && typeof v === 'string') {
        out[k] = v;
      }
    }
  }
  return out;
}

/**
 * Best-effort group kill. We rely on `detached: true` at spawn so the child
 * leads its own process group; `process.kill(-pid, sig)` then reaches every
 * descendant. If the negative-pid form fails (process already gone or we're
 * on a platform that rejects it), fall back to the direct pid as a courtesy.
 */
function groupKill(pid: number | undefined, signal: NodeJS.Signals): void {
  if (typeof pid !== 'number' || !Number.isFinite(pid)) return;
  try {
    process.kill(-pid, signal);
  } catch {
    try {
      process.kill(pid, signal);
    } catch {
      /* already gone */
    }
  }
}

/**
 * Kill what is left in the child's process group once the child itself has
 * exited. Group-only: after exit the pid may be recycled, so never fall back
 * to signalling the bare pid.
 */
function groupKillOnly(pid: number | undefined): void {
  if (typeof pid !== 'number' || !Number.isFinite(pid)) return;
  try { process.kill(-pid, 'SIGKILL'); } catch { /* group already empty */ }
}

export async function execBg(input: ExecBgInput): Promise<ExecBgResult> {
  const start = Date.now();
  const elapsed = (): number => Date.now() - start;

  if (!Array.isArray(input.command) || input.command.length === 0) {
    return { kind: 'spawn-error', message: 'empty command', durationMs: elapsed() };
  }

  const [cmd, ...args] = input.command;
  const env = buildEnv(input.env);
  const cwd = input.cwd ?? process.cwd();

  return new Promise<ExecBgResult>((resolve) => {
    let settled = false;
    let stdout = '';
    let stdoutBytes = 0;
    let stderr = '';
    let stderrBytes = 0;
    let truncated = false;
    let timedOut = false;
    let timeoutTimer: NodeJS.Timeout | null = null;
    let killTimer: NodeJS.Timeout | null = null;
    let forceTimer: NodeJS.Timeout | null = null;
    /** Set once the direct child has exited (its `exit` event), even if `close` is still pending. */
    let exited = false;
    let exitCode: number | null = null;

    const settle = (result: ExecBgResult): void => {
      if (settled) return;
      settled = true;
      if (timeoutTimer) { clearTimeout(timeoutTimer); timeoutTimer = null; }
      if (killTimer) { clearTimeout(killTimer); killTimer = null; }
      if (forceTimer) { clearTimeout(forceTimer); forceTimer = null; }
      resolve(result);
    };

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(cmd, args, {
        cwd,
        env,
        detached: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'spawn failed';
      settle({ kind: 'spawn-error', message, durationMs: elapsed() });
      return;
    }

    // Pipe stdin if provided. Swallow EPIPE — the child may have exited
    // before consuming everything.
    if (child.stdin) {
      child.stdin.on('error', () => { /* EPIPE etc. — ignore */ });
      if (typeof input.stdin === 'string') {
        try { child.stdin.write(input.stdin); } catch { /* ignore */ }
      }
      try { child.stdin.end(); } catch { /* ignore */ }
    }

    // Settle from an exit code (or null for "killed by a signal"). Used by
    // `close` and, if a descendant keeps the pipes open, by the forced path.
    const finish = (code: number | null): void => {
      if (settled) return;
      if (timedOut) {
        settle({ kind: 'timeout', stdout, durationMs: elapsed() });
        return;
      }
      // Our own byte-cap kill is a success with a cut-off body: the command
      // died from our SIGTERM (code null) or handled it the conventional way
      // (exit 143 = 128 + SIGTERM, as a JVM or a shell trap does). Any other
      // number is the command failing on its own, even if it had already
      // printed past the cap.
      if (code === 0 || (truncated && (code === null || code === SIGTERM_EXIT))) {
        settle({ kind: 'ok', stdout, truncated, exitCode: 0, durationMs: elapsed() });
        return;
      }
      // Non-zero or killed-by-signal (code === null) → treat as non-zero with
      // best-effort exit code. -1 signals "killed without numeric exit".
      const exitCode = typeof code === 'number' ? code : -1;
      settle({ kind: 'nonzero', stdout, stderr, exitCode, durationMs: elapsed() });
    };

    // Schedule SIGKILL after SIGTERM grace, clearing any previously scheduled
    // SIGKILL first. Without the clear, a byte-cap kill followed by a wall-time
    // kill (or vice versa) orphans the earlier timer — the SIGKILL we lose
    // reference to fires unconditionally and can't be cancelled by settle().
    // After SIGKILL, give `close` a moment and then settle regardless: a
    // setsid descendant holding the pipes would otherwise block it forever.
    const scheduleSigkill = (): void => {
      if (killTimer) clearTimeout(killTimer);
      killTimer = setTimeout(() => {
        if (exited) groupKillOnly(child.pid);
        else groupKill(child.pid, 'SIGKILL');
        if (forceTimer) clearTimeout(forceTimer);
        forceTimer = setTimeout(() => {
          child.stdout?.destroy();
          child.stderr?.destroy();
          finish(exited ? exitCode : null);
        }, FORCE_SETTLE_MS);
      }, SIGKILL_GRACE_MS);
    };

    // The cap result is final: a wall-clock timeout firing during the SIGKILL
    // grace must not turn a truncated ok into a timeout.
    const capReached = (): void => {
      if (timeoutTimer) { clearTimeout(timeoutTimer); timeoutTimer = null; }
      if (exited) groupKillOnly(child.pid);
      else groupKill(child.pid, 'SIGTERM');
      scheduleSigkill();
    };

    if (child.stdout) {
      child.stdout.on('data', (chunk: Buffer) => {
        if (truncated) return;
        // Output that exactly fills the cap is not truncated until more
        // arrives, so a command that prints maxBytes and ends isn't marked cut.
        if (stdoutBytes >= input.maxBytes) {
          truncated = true;
          capReached();
          return;
        }
        const remaining = input.maxBytes - stdoutBytes;
        if (chunk.length <= remaining) {
          stdout += chunk.toString('utf8');
          stdoutBytes += chunk.length;
        } else {
          stdout += chunk.slice(0, remaining).toString('utf8');
          stdoutBytes = input.maxBytes;
          truncated = true;
          capReached();
        }
      });
      child.stdout.on('error', () => { /* ignore */ });
    }

    if (child.stderr) {
      child.stderr.on('data', (chunk: Buffer) => {
        if (stderrBytes >= STDERR_CAP_BYTES) return;
        const remaining = STDERR_CAP_BYTES - stderrBytes;
        const slice = chunk.length <= remaining ? chunk : chunk.slice(0, remaining);
        stderr += slice.toString('utf8');
        stderrBytes += slice.length;
      });
      child.stderr.on('error', () => { /* ignore */ });
    }

    // Wall-clock timeout — group-kill then SIGKILL after grace.
    timeoutTimer = setTimeout(() => {
      timedOut = true;
      groupKill(child.pid, 'SIGTERM');
      scheduleSigkill();
    }, input.timeoutMs);

    child.on('error', (err: Error & { code?: string }) => {
      // Spawn-level failure (ENOENT, EACCES, ...). Only treat as spawn-error
      // before exit fires; after exit, errors are usually post-close noise.
      if (settled) return;
      settle({ kind: 'spawn-error', message: err.message || String(err.code ?? 'spawn error'), durationMs: elapsed() });
    });

    // The direct child is gone but `close` waits for every holder of its pipes.
    // Give the pipes a moment to drain, then settle with the real exit code
    // instead of letting a lingering descendant turn it into a timeout.
    child.on('exit', (code: number | null) => {
      exited = true;
      exitCode = code;
      if (settled || forceTimer) return;
      if (timeoutTimer) { clearTimeout(timeoutTimer); timeoutTimer = null; }
      forceTimer = setTimeout(() => {
        groupKillOnly(child.pid);
        child.stdout?.destroy();
        child.stderr?.destroy();
        finish(exitCode);
      }, EXIT_DRAIN_MS);
    });

    child.on('close', (code: number | null) => finish(code));
  });
}
