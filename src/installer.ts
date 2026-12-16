import { existsSync, readdirSync, statSync, copyFileSync, fchmodSync, unlinkSync, mkdirSync, rmdirSync, renameSync, openSync, writeSync, fsyncSync, closeSync } from 'node:fs';
import { join, dirname, resolve, basename } from 'node:path';
import { homedir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { sanitizeTermString } from './normalize.js';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { runWizard } from './installer-wizard.js';
import { saveConfig, loadConfig, presetLayout, type WizardResult } from './config.js';
import { getBanner, getSubtitle } from './tui/banner.js';
import { assertWritable, readJsonObject, writeTarget } from './utils/json-file.js';
import {
  CC_DROPPED_SUBAGENT_STATUSLINE,
  MIN_CC_MODS,
  MOD_INSTALL_COMMAND,
  detectCcVersion,
  subagentPanel,
} from './cc-version.js';

// ── ANSI helpers ────────────────────────────────────────────────────
const RST = '\x1b[0m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const CYAN = '\x1b[36m';
const DIM = '\x1b[2m';

const ok = (msg: string) => `${GREEN}✓${RST} ${msg}`;
const warn = (msg: string) => `${YELLOW}⚠${RST} ${msg}`;
const header = () => `\n${CYAN} lumira installer${RST}\n`;

// ── StatusLine value ────────────────────────────────────────────────
// The per-render command. `lumira` (a real global bin) runs the compiled
// binary directly (~60ms). `npx lumira` resolves from cache (~150-300ms).
// `npx lumira@latest` hits the npm registry EVERY render (~600ms) — never
// write that form; it's the perf bug this installer migrates away from.
// `refreshInterval` is scoped to the MAIN statusLine only (see HudConfig
// JSDoc) — callers registering `subagentStatusLine` must omit it.
function makeStatusLine(command: string, refreshInterval?: number) {
  return refreshInterval != null
    ? { type: 'command' as const, command, padding: 0, refreshInterval }
    : { type: 'command' as const, command, padding: 0 };
}

// Does the already-written statusLine's refreshInterval differ from what
// config.json now asks for? Drives the re-run-after-editing-config path so
// changing `refreshInterval` in config.json takes effect without forcing a
// full command rewrite. `desired: undefined` means "config.json doesn't
// manage this field" — NOT "remove it" — so a value the user added to
// settings.json by hand (or via an older lumira version) is left alone.
function refreshIntervalChanged(current: unknown, desired: number | undefined): boolean {
  if (desired === undefined) return false;
  const currentValue = current && typeof current === 'object'
    ? (current as Record<string, unknown>).refreshInterval
    : undefined;
  return currentValue !== desired;
}

/** Atomically write settings.json: temp file + fsync + rename. Mode 0600 for a new file, the existing mode otherwise. */
function writeSettingsAtomic(settings: Record<string, unknown>, settingsPath: string): void {
  const target = writeTarget(settingsPath);
  mkdirSync(dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.${Date.now()}.lumira.tmp`;
  // A new file is private to the user; an existing one keeps its permissions
  // (settings.json is commonly 0644, and the rename would otherwise tighten it).
  let mode = 0o600;
  // statusLine.command is executed, so group/other write bits are never kept.
  try { mode = statSync(target).mode & 0o755; } catch { /* new file */ }
  try {
    const fd = openSync(tmp, 'wx', mode);
    try { fchmodSync(fd, mode); } catch { /* umask-proofing only; some filesystems reject chmod */ }
    writeSync(fd, JSON.stringify(settings, null, 2) + '\n');
    fsyncSync(fd);
    closeSync(fd);
    renameSync(tmp, target);
  } catch (e) {
    try { unlinkSync(tmp); } catch {}
    throw e;
  }
}

// Back up `source` to `backupPath`. An earlier backup may hold a statusline
// that exists nowhere else, so it is renamed to `backupPath.1`, `.2`, … rather
// than overwritten; the newest stays at the plain name, which is the only one
// uninstall restores from. Returns the rotated file's path, if there was one.
function backUpSettings(source: string, backupPath: string): string | undefined {
  let rotated: string | undefined;
  if (existsSync(backupPath)) {
    let n = 1;
    while (existsSync(`${backupPath}.${n}`)) n++;
    rotated = `${backupPath}.${n}`;
    renameSync(backupPath, rotated);
  }
  copyFileSync(source, backupPath);
  return rotated;
}

// Rank a statusLine command by per-render speed (higher = faster).
//   3 = bare `lumira` binary — always resolves to the current installed version
//   2 = node /path/dist/index.js or plugin-cache path — fast but version-pinned
//   1 = npx, cached    (`npx lumira`)
//   0 = npx, registry  (`npx lumira@latest` / any pinned `@version`)
// Used to decide migration: only ever rewrite TOWARD a faster form.
// Speed 3 vs 2 distinction matters: a plugin-cache path (speed 2) can point to
// a stale version even after `npm i -g lumira`, so the installer must migrate it
// to the bare `lumira` binary when the global bin is available.
export function commandSpeed(command: string): 0 | 1 | 2 | 3 {
  const c = command.trim();
  // `npx` as a bare word or a path basename (e.g. /usr/local/bin/npx, …\npx).
  if (/(^|[\s/\\])npx(\s|$)/.test(c)) {
    return /@(latest|\d)/.test(c) ? 0 : 1;
  }
  // Bare `lumira` (or platform-specific forms like `lumira.cmd`) — always current.
  if (/^lumira(\.cmd|\.exe)?$/.test(c)) return 3;
  // node /path/dist/index.js or plugin-cache — version-pinned, may be stale.
  return 2;
}

// ── Install options (DI for testing) ────────────────────────────────
export interface InstallerOptions {
  settingsPath?: string;
  configPath?: string;
  confirm?: (prompt: string) => Promise<boolean>;
  stdin?: NodeJS.ReadStream | (import('node:stream').Readable & {
    isTTY?: boolean;
    isRaw?: boolean;
    setRawMode?: (flag: boolean) => unknown;
  });
  stdout?: NodeJS.WriteStream | (import('node:stream').Writable & { columns?: number });
  homeOverride?: string;
  // Returns true if a global `lumira` bin is resolvable on PATH.
  hasGlobalBin?: () => boolean;
  // Runs `npm i -g lumira`; returns true on success. Injected in tests.
  installGlobal?: () => boolean;
  // The installed Claude Code's version, or undefined when it can't be read.
  // Defaults to asking `claude --version`; injected in tests.
  ccVersion?: () => string | undefined;
}

// Does any path in `which -a` / `where` output point somewhere that outlives
// the current run? `npx lumira install` puts its own cache's `.bin` on PATH, so
// `lumira` resolves there even with no global install — writing the bare
// command then leaves a statusline that stops working once the run ends.
export function hasPersistentLumiraPath(probeOutput: string): boolean {
  return probeOutput
    .split(/\r?\n/)
    .map(l => l.trim())
    .some(l => l.length > 0 && !/[\\/]_npx[\\/]/.test(l));
}

// Is `lumira` resolvable as a global bin on PATH?
export function defaultHasGlobalBin(): boolean {
  const [probe, args] = process.platform === 'win32' ? ['where', ['lumira']] : ['which', ['-a', 'lumira']];
  try {
    const out = execFileSync(probe, args, { stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000, cwd: homedir(), encoding: 'utf8' });
    return hasPersistentLumiraPath(out);
  } catch {
    return false;
  }
}

// Install lumira globally so the per-render command can invoke it directly.
export function defaultInstallGlobal(): boolean {
  try {
    execFileSync('npm', ['install', '-g', 'lumira'], { stdio: 'inherit', timeout: 120000, cwd: homedir() });
    return true;
  } catch {
    return false;
  }
}

// Resolve the fastest statusLine command available in this environment.
// In a TTY with no global bin, offer to `npm i -g lumira` (confirmed) so the
// command can be the direct `lumira`; otherwise fall back to cached `npx lumira`.
async function resolveStatusLineCommand(ctx: {
  isTTY: boolean;
  confirm: (prompt: string) => Promise<boolean>;
  hasGlobalBin: () => boolean;
  installGlobal: () => boolean;
  lines: string[];
}): Promise<string> {
  if (ctx.hasGlobalBin()) return 'lumira';

  if (ctx.isTTY) {
    const accepted = await ctx.confirm('Install lumira globally for ~10× faster rendering (npm i -g lumira)?');
    if (accepted) {
      if (ctx.installGlobal()) {
        ctx.lines.push(ok('Installed lumira globally — statusline runs the compiled binary directly'));
        return 'lumira';
      }
      ctx.lines.push(warn('Global install failed — using npx for now (run npm i -g lumira later for full speed)'));
      return 'npx lumira';
    }
    ctx.lines.push(`  ${DIM}Tip: npm i -g lumira for ~10× faster rendering${RST}`);
  }
  return 'npx lumira';
}

function defaultSettingsPath(): string {
  return join(homedir(), '.claude', 'settings.json');
}

function defaultConfigPath(): string {
  return join(homedir(), '.config', 'lumira', 'config.json');
}

function isLumira(statusLine: unknown): boolean {
  if (!statusLine || typeof statusLine !== 'object') return false;
  const sl = statusLine as Record<string, unknown>;
  return typeof sl.command === 'string' && sl.command.includes('lumira');
}

// `<statusLine command> subagent` as the installer writes it: the bare binary,
// npx, or node on lumira's dist (a global install, the plugin cache, a
// checkout, or the plugin root variable). Stricter than isLumira on purpose —
// that one is a substring match, fine for restoring what uninstall finds, too
// loose for deleting a command the user may have written.
const LUMIRA_SUBAGENT_COMMAND =
  /^(?:lumira|npx(?: -y)? lumira(?:@\S+)?|node\s+"?(?:\S*[\\/]lumira[\\/](?:\S*[\\/])?|\$\{CLAUDE_PLUGIN_ROOT\}[\\/])dist[\\/]index\.js"?)\s+subagent$/;

function isLumiraSubagent(entry: unknown): boolean {
  if (!entry || typeof entry !== 'object') return false;
  const command = (entry as Record<string, unknown>).command;
  return typeof command === 'string' && LUMIRA_SUBAGENT_COMMAND.test(command.trim());
}

// ── Prompt helper ───────────────────────────────────────────────────
export function promptYN(
  question: string,
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stdout,
): Promise<boolean> {
  const rl = createInterface({ input, output });
  return new Promise((resolve, reject) => {
    // Ctrl+C cancels the whole install: answering "no" would carry on and
    // write settings.json at the global-install or subagent prompts.
    rl.once('SIGINT', () => {
      reject(new Error('Cancelled — settings.json and config.json were not changed.'));
      rl.close();
    });
    // Without this, stdin closing before an answer (a piped or CI install)
    // leaves the promise pending and node exits 0 having done nothing.
    rl.once('close', () => resolve(false));
    rl.question(`${question} (y/N) `, (answer) => {
      resolve(answer.trim().toLowerCase() === 'y');
      rl.close();
    });
  });
}

// ── Skill installer ─────────────────────────────────────────────────
function installSkill(opts: { homeOverride?: string } = {}): string[] {
  const lines: string[] = [];
  const home = opts.homeOverride ?? homedir();

  const thisDir = dirname(fileURLToPath(import.meta.url));
  const srcFile = resolve(thisDir, '..', 'skills', 'lumira', 'SKILL.md');

  if (!existsSync(srcFile)) {
    lines.push(warn('Skill file not found in package — skipping /lumira skill'));
    return lines;
  }

  const destinations = [
    { label: 'claude', dir: join(home, '.claude') },
    { label: 'qwen',   dir: join(home, '.qwen')   },
  ];

  for (const { label, dir } of destinations) {
    if (label === 'qwen' && !existsSync(dir)) continue;
    const destDir = join(dir, 'skills', 'lumira');
    const destFile = join(destDir, 'SKILL.md');
    try {
      mkdirSync(destDir, { recursive: true });
      copyFileSync(srcFile, destFile);
      lines.push(ok(`Installed ${DIM}/lumira${RST} skill → ${DIM}${destDir}/${RST}`));
    } catch {
      lines.push(warn(`Could not install /lumira skill to ${destDir}`));
    }
  }

  return lines;
}

// Shared footer emitted at the end of every successful install path:
// skill install + Qwen-detected notice + restart message. Keeps the two
// success branches (already-configured vs fresh-install) from drifting.
function emitFooter(lines: string[], homeOverride?: string): void {
  lines.push(...installSkill({ homeOverride }));
  if (existsSync(join(homeOverride ?? homedir(), '.qwen'))) {
    lines.push('');
    lines.push('  ℹ Qwen Code detected — in Qwen sessions, lumira renders');
    lines.push('    single-line automatically. Your preset above applies to Claude Code.');
  }
  lines.push(`  ${DIM}Tip: lumira widget enable to add user-defined statusline segments${RST}`);
  lines.push(`\n  Restart Claude Code to see your statusline.\n`);
}

// ── Install ─────────────────────────────────────────────────────────
/**
 * Optionally register Claude Code's `subagentStatusLine` hook (CC ≥ 2.1.x)
 * alongside the main statusLine, pointing it at `<cmd> subagent`.
 *
 * Opt-in and interactive-only: we never add a second settings key without
 * explicit consent, and skip silently in non-TTY runs (so CI/scripted installs
 * stay predictable). No-op when it already points at lumira. Returns true when
 * the key was added, so the caller knows it must flush settings to disk.
 */
async function maybeRegisterSubagent(args: {
  settings: Record<string, unknown>;
  baseCmd: string;
  confirm: (q: string) => Promise<boolean>;
  isTTY: boolean;
  lines: string[];
}): Promise<boolean> {
  const { settings, baseCmd, confirm, isTTY, lines } = args;
  // Only register when the key is absent. If it's already lumira there's nothing
  // to do; if it's a *foreign* command we leave it untouched rather than clobber
  // a user's own subagent renderer without an explicit backup/replace flow.
  if (settings.subagentStatusLine != null) return false;
  if (!isTTY) return false;
  const accepted = await confirm('Customize subagent panel rows too? (subagentStatusLine)');
  if (!accepted) return false;
  settings.subagentStatusLine = makeStatusLine(`${baseCmd} subagent`);
  lines.push(ok(`Configured subagentStatusLine → ${DIM}${baseCmd} subagent${RST}`));
  return true;
}

/**
 * Decide what to do about the agent panel for the installed Claude Code.
 *
 * `subagentStatusLine` was removed in 2.1.323, so past that point registering
 * it would write a key Claude Code ignores (and warns about). Instead:
 *  - before 2.1.323: offer it, as always;
 *  - 2.1.330 or later: drop the entry lumira itself registered earlier and
 *    print the mod's install line — never run it, the install asks the user
 *    questions of its own;
 *  - in between, or when the version can't be read: leave settings alone;
 *    say the mod needs a newer Claude Code, or print the line.
 * Only an entry in the exact shape lumira writes (`<its command> subagent`)
 * counts as lumira's; any other command, even one that mentions lumira, is
 * never touched. The version is read here, once, not up front: an install
 * that is declined or fails earlier never spawns `claude`. Returns true when
 * settings changed, so the caller knows to write them.
 */
async function handleAgentPanel(args: {
  settings: Record<string, unknown>;
  baseCmd: string;
  confirm: (q: string) => Promise<boolean>;
  isTTY: boolean;
  lines: string[];
  ccVersion: () => string | undefined;
}): Promise<boolean> {
  const { settings, lines } = args;
  const ccVersion = args.ccVersion();
  const modLine = `  ${DIM}Agent panel rows (Claude Code ${MIN_CC_MODS}+): ${MOD_INSTALL_COMMAND}${RST}`;

  switch (subagentPanel(ccVersion)) {
    case 'statusline':
      return maybeRegisterSubagent(args);
    case 'too-old-for-mod':
      lines.push(warn(
        `Claude Code ${ccVersion} no longer reads subagentStatusLine, and the lumira-agentrow mod needs ${MIN_CC_MODS} or later — update Claude Code to customize agent rows`,
      ));
      return false;
    case 'unknown':
      lines.push(modLine);
      return false;
    case 'mod': {
      let changed = false;
      if (isLumiraSubagent(settings.subagentStatusLine)) {
        delete settings.subagentStatusLine;
        lines.push(ok(`Removed subagentStatusLine — Claude Code ${CC_DROPPED_SUBAGENT_STATUSLINE}+ no longer reads it`));
        changed = true;
      }
      lines.push(modLine);
      return changed;
    }
  }
}

export async function install(opts: InstallerOptions = {}): Promise<string> {
  const settingsPath = opts.settingsPath ?? defaultSettingsPath();
  const configPath = opts.configPath ?? defaultConfigPath();
  const backupPath = settingsPath + '.lumira.bak';
  const confirm = opts.confirm ?? promptYN;
  const stdin = opts.stdin ?? process.stdin;
  const stdout = opts.stdout ?? process.stdout;
  const hasGlobalBin = opts.hasGlobalBin ?? defaultHasGlobalBin;
  const installGlobal = opts.installGlobal ?? defaultInstallGlobal;
  const getCcVersion = opts.ccVersion ?? detectCcVersion;
  const lines: string[] = [];

  // Build banner prelude (shown on each wizard frame so it survives screen clears)
  let prelude = '';
  if (stdin?.isTTY) {
    const banner = getBanner({ width: (stdout as { columns?: number } | undefined)?.columns });
    if (banner) {
      const subtitle = getSubtitle();
      prelude = banner + '\n ' + subtitle + '\n\n';
    }
  }

  // ── settings.json read + early replacement confirmation ───────
  // Read settings and confirm before running the wizard, so the user
  // doesn't waste time configuring preset/theme/icons only to decline
  // the replacement at the end.
  let settings: Record<string, unknown> = {};

  // Resolve both write targets first: a link into a missing directory must
  // fail here, not after settings.json has been rewritten and backed up.
  const settingsTarget = writeTarget(settingsPath);
  const configTarget = writeTarget(configPath);
  assertWritable(settingsTarget);
  assertWritable(configTarget);
  if (existsSync(settingsTarget)) settings = readJsonObject(settingsTarget);
  // finalize() saves config.json after settings.json is already written —
  // check it can be saved now, so a broken config stops the install untouched.
  if (existsSync(configTarget)) readJsonObject(configTarget);

  const hasForeignStatusLine = settings.statusLine && !isLumira(settings.statusLine);
  if (hasForeignStatusLine) {
    const rawCmd = (settings.statusLine as Record<string, unknown>).command ?? 'unknown';
    const currentCmd = sanitizeTermString(String(rawCmd));
    lines.push(warn(`Current statusline: ${YELLOW}${currentCmd}${RST}`));
    const accepted = await confirm('Replace with lumira?');
    if (!accepted) {
      lines.push(`\n  Aborted. No changes made.\n`);
      return lines.join('\n') + '\n';
    }
  }

  // Load existing config to pre-populate wizard selections
  const existingConfig = loadConfig(dirname(configPath));
  const current = {
    preset: existingConfig.preset,
    theme: existingConfig.theme,
    icons: existingConfig.icons,
  };
  const desiredRefreshInterval = existingConfig.refreshInterval;

  // Determine wizard result
  let wizard: WizardResult;
  if (stdin?.isTTY) {
    const result = await runWizard({ current, prelude, stdin, stdout });
    if (result === null) {
      lines.push(`\n  Installation cancelled.\n`);
      return lines.join('\n') + '\n';
    }
    wizard = result;
  } else {
    // Non-TTY: preserve any existing preset/theme/icons; only default the fields
    // that were genuinely unset. Never wipe a user's live config.
    const preset = current.preset ?? 'balanced';
    const icons = current.icons ?? 'nerd';
    wizard = { preset, icons };
    if (current.theme !== undefined) wizard.theme = current.theme;

    const isFirstInstall = current.preset === undefined && current.icons === undefined && current.theme === undefined;
    const verb = isFirstInstall ? 'using defaults' : 'keeping existing config';

    const parts = [`preset: ${preset}`, `icons: ${icons}`];
    if (wizard.theme !== undefined) parts.push(`theme: ${wizard.theme}`);
    lines.push(ok(`Non-interactive mode — ${verb} (${parts.join(', ')})`));
  }

  // Save config + emit footer + render output. Shared by every exit below.
  const finalize = (): string => {
    saveConfig(wizard, configPath);
    lines.push(ok(`Saved config → ${DIM}${configPath}${RST}`));
    // An explicit `layout` outranks the preset's, and the wizard preview shows
    // the preset's — say so instead of leaving the mismatch to be discovered.
    const savedLayout = readJsonObject(configTarget).layout;
    const presetPicks = presetLayout(wizard.preset);
    if ((savedLayout === 'multiline' || savedLayout === 'singleline' || savedLayout === 'auto') && savedLayout !== presetPicks) {
      lines.push(warn(`config.json sets layout "${savedLayout}", which overrides the ${wizard.preset} preset's "${presetPicks}" — remove the layout key to use the preset's`));
    }
    emitFooter(lines, opts.homeOverride);
    return lines.join('\n') + '\n';
  };

  // ── settings.json replace / backup / migrate ───────────────────
  const existingIsLumira = !!settings.statusLine && isLumira(settings.statusLine);
  const existingCmd = existingIsLumira
    ? String((settings.statusLine as Record<string, unknown>).command ?? '')
    : '';

  // Already on the bare `lumira` binary — optimal, nothing to rewrite.
  // A node /path/dist/index.js or plugin-cache path (speed 2) is NOT skipped
  // here — it may point to a stale version and should be migrated to `lumira`.
  if (existingIsLumira && commandSpeed(existingCmd) >= 3) {
    lines.push(ok('lumira is already configured (optimal command)'));
    // Command needs no rewrite, but refreshInterval may have changed in
    // config.json since the last install — keep it in sync either way.
    let needsWrite = false;
    if (refreshIntervalChanged(settings.statusLine, desiredRefreshInterval)) {
      // Patch the field in place — never rebuild the object wholesale here,
      // or any other key already on statusLine (a custom `padding`, a
      // foreign extension field) would be silently discarded.
      settings.statusLine = { ...(settings.statusLine as Record<string, unknown>), refreshInterval: desiredRefreshInterval };
      needsWrite = true;
    }
    // A returning user may still want to opt into the subagent hook — offer
    // it and flush only if they accept.
    const panelChanged = await handleAgentPanel({ settings, baseCmd: existingCmd, confirm, isTTY: !!stdin?.isTTY, lines, ccVersion: getCcVersion });
    if (panelChanged || needsWrite) writeSettingsAtomic(settings, settingsPath);
    return finalize();
  }

  // Resolve the fastest per-render command this environment can offer.
  const resolvedCmd = await resolveStatusLineCommand({
    isTTY: !!stdin?.isTTY, confirm, hasGlobalBin, installGlobal, lines,
  });

  if (existingIsLumira) {
    // Existing lumira command (npx form) — only rewrite if strictly faster,
    // so we never downgrade a user's direct binary to npx.
    if (commandSpeed(resolvedCmd) <= commandSpeed(existingCmd)) {
      lines.push(ok('lumira is already configured'));
      let needsWrite = false;
      if (refreshIntervalChanged(settings.statusLine, desiredRefreshInterval)) {
        // Patch in place — see the identical rationale in the branch above.
        settings.statusLine = { ...(settings.statusLine as Record<string, unknown>), refreshInterval: desiredRefreshInterval };
        needsWrite = true;
      }
      const panelChanged = await handleAgentPanel({ settings, baseCmd: existingCmd, confirm, isTTY: !!stdin?.isTTY, lines, ccVersion: getCcVersion });
      if (panelChanged || needsWrite) writeSettingsAtomic(settings, settingsPath);
      return finalize();
    }
  }
  // Foreign statusLine already confirmed above — back it up just before the
  // write, after the last prompt, so a Ctrl+C there leaves no stray backup.
  const backUpForeign = !existingIsLumira && !!settings.statusLine;

  // `desiredRefreshInterval` undefined means config.json doesn't manage this
  // field — fall back to whatever refreshInterval is already on the existing
  // lumira statusLine (if any) so an upgrade never silently deletes a value
  // the user set by hand (see refreshIntervalChanged's doc above).
  const existingRefreshInterval = existingIsLumira
    ? (settings.statusLine as Record<string, unknown>).refreshInterval as number | undefined
    : undefined;
  settings.statusLine = makeStatusLine(resolvedCmd, desiredRefreshInterval ?? existingRefreshInterval);
  await handleAgentPanel({ settings, baseCmd: resolvedCmd, confirm, isTTY: !!stdin?.isTTY, lines, ccVersion: getCcVersion });
  if (backUpForeign) {
    const rotated = backUpSettings(settingsPath, backupPath);
    lines.push(ok(`Backed up existing settings → ${DIM}settings.json.lumira.bak${RST}`));
    if (rotated) lines.push(`  ${DIM}The previous backup is now ${basename(rotated)}${RST}`);
  }
  writeSettingsAtomic(settings, settingsPath);
  lines.push(ok(existingIsLumira
    ? `Upgraded statusline command → ${DIM}${resolvedCmd}${RST} (faster)`
    : 'Configured lumira as statusline'));

  return finalize();
}

// ── Uninstall ───────────────────────────────────────────────────────
export function uninstall(opts: InstallerOptions = {}): string {
  const settingsPath = opts.settingsPath ?? defaultSettingsPath();
  const backupPath = settingsPath + '.lumira.bak';
  const home = opts.homeOverride ?? homedir();
  const lines: string[] = [header()];

  if (!existsSync(settingsPath)) {
    lines.push(ok('Nothing to uninstall — no settings.json found'));
    return lines.join('\n') + '\n';
  }

  // Throws (exit 1 from the CLI) when settings.json is unreadable or not a
  // JSON object — nothing is written and the backup stays for a retry.
  const uninstSettings = readJsonObject(settingsPath);

  // The backup is the whole settings.json from before install, so restoring
  // the file would also undo every edit made since. Take only the keys
  // lumira replaced. A corrupt backup is kept: it still holds the previous
  // statusline for the user to recover by hand.
  let backup: Record<string, unknown> | undefined;
  if (existsSync(backupPath)) {
    try {
      // Install only writes a backup holding a statusline, so an empty one is
      // corrupt — unlike settings.json, where empty just means "no settings".
      if (statSync(backupPath).size === 0) throw new Error('empty backup');
      backup = readJsonObject(backupPath);
    } catch {
      lines.push(warn(`Backup file is corrupt — skipping restore, kept at ${DIM}${backupPath}${RST}`));
    }
  }

  let changed = false;
  let restored = false;
  for (const key of ['statusLine', 'subagentStatusLine']) {
    if (!isLumira(uninstSettings[key])) continue;
    changed = true;
    if (backup?.[key] !== undefined) {
      uninstSettings[key] = backup[key];
      restored = true;
    } else {
      delete uninstSettings[key];
    }
  }
  if (changed) {
    writeSettingsAtomic(uninstSettings, settingsPath);
    if (restored) unlinkSync(backupPath);
    lines.push(ok(restored ? 'Restored previous statusline from backup' : 'Removed lumira statusline from settings'));
  } else {
    lines.push(ok('lumira is not configured in settings.json — nothing to change'));
  }

  // Older backups rotated by install are never restored or deleted here, and
  // each is a full copy of a past settings.json (env tokens included): name them.
  try {
    const prefix = `${basename(backupPath)}.`;
    const rotated = readdirSync(dirname(backupPath))
      .filter(f => f.startsWith(prefix) && /^\d+$/.test(f.slice(prefix.length)))
      .sort((a, b) => Number(a.slice(prefix.length)) - Number(b.slice(prefix.length)));
    if (rotated.length > 0) {
      lines.push(warn(`Older backups were kept: ${rotated.join(', ')} (in ${dirname(backupPath)}) — delete them if you no longer need them`));
    }
  } catch { /* unreadable directory: nothing to list */ }

  // Remove skill from both destinations (best effort)
  for (const root of [join(home, '.claude'), join(home, '.qwen')]) {
    const skillFile = join(root, 'skills', 'lumira', 'SKILL.md');
    if (existsSync(skillFile)) {
      try {
        unlinkSync(skillFile);
        try { rmdirSync(dirname(skillFile)); } catch { /* dir not empty, ok */ }
        try { rmdirSync(dirname(dirname(skillFile))); } catch { /* parent skills/ not empty, ok */ }
      } catch { /* best effort */ }
    }
  }

  lines.push(`\n  Restart Claude Code to apply changes.\n`);
  return lines.join('\n') + '\n';
}
