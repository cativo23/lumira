import { execFileSync } from 'node:child_process';
import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execBg } from '../../src/utils/exec-bg.js';

describe('execBg', () => {
  it('happy path — captures stdout and resolves ok', async () => {
    const result = await execBg({
      command: ['node', '-e', "process.stdout.write('hi')"],
      timeoutMs: 1500,
      maxBytes: 1024,
    });
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') {
      expect(result.stdout).toBe('hi');
      expect(result.truncated).toBe(false);
      expect(result.exitCode).toBe(0);
      expect(typeof result.durationMs).toBe('number');
    }
  }, 3000);

  it('truncates stdout when exceeding maxBytes and kills process', async () => {
    const result = await execBg({
      command: ['node', '-e', "setInterval(() => process.stdout.write('x'.repeat(1000)), 5)"],
      timeoutMs: 1500,
      maxBytes: 100,
    });
    // A byte-cap kill is a success with a cut-off body, never an error: the
    // renderer hides `nonzero` results under onError:'hide'.
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') {
      expect(result.truncated).toBe(true);
      expect(result.stdout.length).toBe(100);
    }
  }, 3000);

  it('settles after the kill grace even when a setsid descendant keeps the pipe open', async () => {
    const holder = "require('child_process').spawn('sleep',['3'],{detached:true,stdio:['ignore','inherit','ignore']}); setInterval(() => {}, 1000)";
    const start = Date.now();
    const result = await execBg({ command: ['node', '-e', holder], timeoutMs: 200, maxBytes: 1024 });
    expect(Date.now() - start).toBeLessThan(1500);
    expect(result.kind).toBe('timeout');
  }, 6000);

  it('settles on a byte-cap kill even when a setsid descendant keeps the pipe open', async () => {
    const holder = "require('child_process').spawn('sleep',['3'],{detached:true,stdio:['ignore','inherit','ignore']}); setInterval(() => process.stdout.write('x'.repeat(1000)), 5)";
    const start = Date.now();
    const result = await execBg({ command: ['node', '-e', holder], timeoutMs: 1800, maxBytes: 100 });
    expect(Date.now() - start).toBeLessThan(1500);
    expect(result.kind).toBe('ok');
  }, 6000);

  it('still reports a cap kill as ok when the command traps SIGTERM and exits with a number', async () => {
    const result = await execBg({
      command: ['sh', '-c', 'trap "exit 143" TERM; while :; do printf xxxxxxxx; sleep 0.01; done'],
      timeoutMs: 1500,
      maxBytes: 16,
    });
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') expect(result.truncated).toBe(true);
  }, 4000);

  it('lets the byte-cap result win over a shorter wall-clock timeout when SIGTERM is ignored', async () => {
    const result = await execBg({
      command: ['sh', '-c', 'trap "" TERM; printf xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx; while :; do sleep 1; done'],
      timeoutMs: 100,
      maxBytes: 16,
    });
    expect(result.kind).toBe('ok');
  }, 4000);

  it('keeps a failure exit code other than 143 as nonzero after a cap kill', async () => {
    // Deterministic: the code comes from the SIGTERM handler, so it cannot race
    // the cap kill the way a plain "print a lot, then exit 22" would.
    const result = await execBg({
      command: ['sh', '-c', 'trap "exit 22" TERM; printf "%0300d" 0; while :; do :; done'],
      timeoutMs: 1500,
      maxBytes: 256,
    });
    expect(result.kind).toBe('nonzero');
    if (result.kind === 'nonzero') expect(result.exitCode).toBe(22);
  }, 4000);

  it('does not call output of exactly maxBytes truncated when the command ends on its own', async () => {
    const result = await execBg({
      command: ['sh', '-c', 'printf 0123456789abcdef'],
      timeoutMs: 1500,
      maxBytes: 16,
    });
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') {
      expect(result.truncated).toBe(false);
      expect(result.stdout).toBe('0123456789abcdef');
    }
  }, 4000);

  it('stops leftover background processes of the same process group', async () => {
    // Unique per test run so a parallel run's sleeper is never matched or killed.
    const marker = `sleep 3${process.pid}`;
    try {
      const result = await execBg({
        command: ['sh', '-c', `${marker} & echo hi`],
        timeoutMs: 1500,
        maxBytes: 1024,
      });
      expect(result.kind).toBe('ok');
      await new Promise(r => setTimeout(r, 150));
      let alive = true;
      try { execFileSync('pgrep', ['-f', marker], { stdio: 'ignore' }); } catch { alive = false; }
      expect(alive).toBe(false);
    } finally {
      try { execFileSync('pkill', ['-f', marker], { stdio: 'ignore' }); } catch { /* none left */ }
    }
  }, 6000);

  it('keeps the real exit code when a descendant holds the pipes after the command exits', async () => {
    const start = Date.now();
    const result = await execBg({
      command: ['sh', '-c', 'setsid sleep 3 & exit 3'],
      timeoutMs: 1500,
      maxBytes: 1024,
    });
    expect(Date.now() - start).toBeLessThan(1000);
    expect(result.kind).toBe('nonzero');
    if (result.kind === 'nonzero') expect(result.exitCode).toBe(3);
  }, 6000);

  it('reports ok for a command that exits 0 while a descendant holds the pipes', async () => {
    const start = Date.now();
    const result = await execBg({
      command: ['sh', '-c', 'setsid sleep 3 & echo hi'],
      timeoutMs: 1500,
      maxBytes: 1024,
    });
    expect(Date.now() - start).toBeLessThan(1000);
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') expect(result.stdout.trim()).toBe('hi');
  }, 6000);

  it('returns timeout when wall-clock exceeded', async () => {
    const start = Date.now();
    const result = await execBg({
      command: ['node', '-e', 'setInterval(() => {}, 1000)'],
      timeoutMs: 200,
      maxBytes: 1024,
    });
    const elapsed = Date.now() - start;
    expect(result.kind).toBe('timeout');
    if (result.kind === 'timeout') {
      expect(typeof result.durationMs).toBe('number');
    }
    expect(elapsed).toBeLessThan(1500);
  }, 3000);

  it('reports non-zero exit code', async () => {
    const result = await execBg({
      command: ['node', '-e', 'process.exit(42)'],
      timeoutMs: 1500,
      maxBytes: 1024,
    });
    expect(result.kind).toBe('nonzero');
    if (result.kind === 'nonzero') {
      expect(result.exitCode).toBe(42);
    }
  }, 3000);

  it('reports spawn error for non-existent binary', async () => {
    const result = await execBg({
      command: ['/this/binary/does/not/exist/lumira-test'],
      timeoutMs: 1500,
      maxBytes: 1024,
    });
    expect(result.kind).toBe('spawn-error');
    if (result.kind === 'spawn-error') {
      expect(result.message.length).toBeGreaterThan(0);
    }
  }, 3000);

  it('strips unwanted env vars by default — only curated set passes through', async () => {
    // Set a custom var on the parent that should NOT leak unless explicitly forwarded.
    process.env.LUMIRA_TEST_LEAK = 'should-not-be-visible';
    try {
      const result = await execBg({
        command: ['node', '-e', "process.stdout.write(String(process.env.LUMIRA_TEST_LEAK || 'undef'))"],
        timeoutMs: 1500,
        maxBytes: 1024,
      });
      expect(result.kind).toBe('ok');
      if (result.kind === 'ok') {
        expect(result.stdout).toBe('undef');
      }
    } finally {
      delete process.env.LUMIRA_TEST_LEAK;
    }
  }, 3000);

  it('passes user env on top of curated minimum', async () => {
    const result = await execBg({
      command: ['node', '-e', "process.stdout.write(String(process.env.LUMIRA_CUSTOM || 'undef'))"],
      timeoutMs: 1500,
      maxBytes: 1024,
      env: { LUMIRA_CUSTOM: 'visible' },
    });
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') {
      expect(result.stdout).toBe('visible');
    }
  }, 3000);

  it('pipes stdin to the child process', async () => {
    const result = await execBg({
      command: ['node', '-e', "let s=''; process.stdin.on('data', d => s+=d); process.stdin.on('end', () => process.stdout.write('got:' + s))"],
      timeoutMs: 1500,
      maxBytes: 1024,
      stdin: 'hello',
    });
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') {
      expect(result.stdout).toBe('got:hello');
    }
  }, 3000);

  it('kills entire process group on timeout (child of child also gone)', async () => {
    // Parent spawns a long-running detached child that writes its PID to a temp file.
    const dir = mkdtempSync(join(tmpdir(), 'lumira-exec-bg-pgkill-'));
    const pidFile = join(dir, 'child.pid');
    try {
      const script = `
        const { spawn } = require('child_process');
        const fs = require('fs');
        const child = spawn('node', ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
        fs.writeFileSync(${JSON.stringify(pidFile)}, String(child.pid));
        setInterval(() => {}, 1000);
      `;
      const result = await execBg({
        command: ['node', '-e', script],
        timeoutMs: 300,
        maxBytes: 1024,
      });
      expect(result.kind).toBe('timeout');

      // Give the kill propagation a moment.
      await new Promise((resolve) => setTimeout(resolve, 200));

      expect(existsSync(pidFile)).toBe(true);
      const { readFileSync } = await import('node:fs');
      const childPid = parseInt(readFileSync(pidFile, 'utf8').trim(), 10);
      expect(Number.isFinite(childPid)).toBe(true);

      // Check whether the child PID is still alive.
      let stillAlive = false;
      try {
        process.kill(childPid, 0);
        stillAlive = true;
      } catch {
        stillAlive = false;
      }
      expect(stillAlive).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 3000);
});
