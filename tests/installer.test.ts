import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync, readdirSync, symlinkSync, lstatSync, chmodSync, statSync } from 'node:fs';
import { join, delimiter } from 'node:path';
import { tmpdir } from 'node:os';
import { PassThrough, Readable, Writable } from 'node:stream';
import { install, uninstall, commandSpeed, promptYN, defaultHasGlobalBin, hasPersistentLumiraPath } from '../src/installer.js';
import { createMockStdin, createMockStdout } from './tui/_mock-stdin.js';

describe('commandSpeed', () => {
  // 0 = npx@registry, 1 = npx cached, 2 = node path (version-pinned), 3 = bare `lumira` (always current)
  it.each([
    ['npx lumira@latest', 0],
    ['npx -y lumira@latest', 0],
    ['npx lumira@1.2.3', 0],
    ['npx lumira', 1],
    ['npx -y lumira', 1],
    ['/usr/local/bin/npx lumira', 1], // path-prefixed npx still counts as npx
    ['node /home/u/lumira/dist/index.js', 2],
    ['node "${CLAUDE_PLUGIN_ROOT}/dist/index.js"', 2],
    ['lumira', 3],   // bare binary — always resolves to current installed version
  ])('ranks %j as speed %i', (cmd, rank) => {
    expect(commandSpeed(cmd as string)).toBe(rank);
  });
});

describe('hasPersistentLumiraPath', () => {
  it('rejects an empty result', () => { expect(hasPersistentLumiraPath('')).toBe(false); });
  it('accepts a global bin', () => { expect(hasPersistentLumiraPath('/usr/local/bin/lumira\n')).toBe(true); });
  it('rejects the bin npx puts on PATH for the run', () => {
    expect(hasPersistentLumiraPath('/home/u/.npm/_npx/5b8b495c0830d316/node_modules/.bin/lumira\n')).toBe(false);
  });
  it('accepts a global bin listed after the npx one', () => {
    expect(hasPersistentLumiraPath('/home/u/.npm/_npx/5b8b/node_modules/.bin/lumira\n/usr/local/bin/lumira\n')).toBe(true);
  });
  it('rejects the npx bin on Windows', () => {
    expect(hasPersistentLumiraPath('C:\\Users\\u\\AppData\\Local\\npm-cache\\_npx\\5b8b\\node_modules\\.bin\\lumira.cmd\r\n')).toBe(false);
  });
  it('accepts a global bin on Windows', () => {
    expect(hasPersistentLumiraPath('C:\\Users\\u\\AppData\\Roaming\\npm\\lumira.cmd\r\n')).toBe(true);
  });
  it('does not mistake a directory that merely contains _npx in its name', () => {
    expect(hasPersistentLumiraPath('/opt/my_npx_tools/bin/lumira\n')).toBe(true);
  });
});

describe('defaultHasGlobalBin', () => {
  let dir: string;
  let savedPath: string | undefined;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lumira-path-')); savedPath = process.env['PATH']; });
  afterEach(() => { process.env['PATH'] = savedPath; rmSync(dir, { recursive: true, force: true }); });

  const binDir = (...parts: string[]) => {
    const d = join(dir, ...parts);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'lumira'), '#!/bin/sh\n');
    chmodSync(join(d, 'lumira'), 0o755);
    return d;
  };
  const systemPath = ['/usr/bin', '/bin'].filter(p => existsSync(p)).join(delimiter);

  it.skipIf(process.platform === 'win32' || !existsSync('/usr/bin/which') && !existsSync('/bin/which'))(
    'is false when lumira only resolves inside the npx cache',
    () => {
      const npx = binDir('_npx', 'abc123', 'node_modules', '.bin');
      process.env['PATH'] = [npx, systemPath].join(delimiter);
      expect(defaultHasGlobalBin()).toBe(false);
    });

  it.skipIf(process.platform === 'win32' || !existsSync('/usr/bin/which') && !existsSync('/bin/which'))(
    'is true when a real global bin exists next to the npx one',
    () => {
      const npx = binDir('_npx', 'abc123', 'node_modules', '.bin');
      const global = binDir('global', 'bin');
      process.env['PATH'] = [npx, global, systemPath].join(delimiter);
      expect(defaultHasGlobalBin()).toBe(true);
    });
});

describe('promptYN', () => {
  const sink = () => new Writable({ write(_c, _e, cb) { cb(); } });

  it('answers no when stdin closes without an answer', async () => {
    await expect(promptYN('Replace?', Readable.from([]), sink())).resolves.toBe(false);
  });

  it('cancels on Ctrl+C at a terminal instead of answering no', async () => {
    const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => {} });
    const output = Object.assign(sink(), { isTTY: true, columns: 80 });
    const answer = promptYN('Install globally?', input, output);
    setImmediate(() => input.write('\x03'));
    await expect(answer).rejects.toThrow(/cancelled/i);
  });

  it('still accepts a piped yes', async () => {
    await expect(promptYN('Replace?', Readable.from(['y\n']), sink())).resolves.toBe(true);
  });
});

describe('install', () => {
  let dir: string;
  let settingsPath: string;
  let backupPath: string;
  let configPath: string;

  // Read back the statusLine command that was written.
  const readCmd = () => JSON.parse(readFileSync(settingsPath, 'utf8')).statusLine.command;
  const flush = () => new Promise((r) => setImmediate(r));
  // Drive the 3-step wizard (preset → theme → icons) to its defaults.
  const completeWizard = async (stdin: ReturnType<typeof createMockStdin>) => {
    await flush(); stdin.pressKey('return');
    await flush(); stdin.pressKey('return');
    await flush(); stdin.pressKey('return');
  };

  // baseOpts: non-TTY, no global bin → resolves to the `npx lumira` fallback
  // (no prompt). installGlobal is stubbed so the real `npm i -g` never runs, and
  // ccVersion is pinned below 2.1.323 so no test depends on the `claude` that
  // happens to be installed where the suite runs.
  const baseOpts = () => ({
    settingsPath,
    configPath,
    homeOverride: dir,
    stdin: createMockStdin(false),
    confirm: async () => true,
    hasGlobalBin: () => false,
    installGlobal: () => true,
    ccVersion: (): string | undefined => '2.1.300',
  });

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'lumira-test-'));
    settingsPath = join(dir, 'settings.json');
    backupPath = join(dir, 'settings.json.lumira.bak');
    configPath = join(dir, 'config.json');
  });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  // ── The fix: what per-render command gets written ────────────────
  describe('statusLine command resolution', () => {
    it('falls back to `npx lumira` when no global bin and non-TTY', async () => {
      const output = await install(baseOpts());
      expect(readCmd()).toBe('npx lumira');
      expect(output).toContain('Configured');
    });

    it('writes the direct `lumira` binary when a global bin is present', async () => {
      const installGlobal = vi.fn(() => true);
      await install({ ...baseOpts(), hasGlobalBin: () => true, installGlobal });
      expect(readCmd()).toBe('lumira');
      expect(installGlobal).not.toHaveBeenCalled(); // already global, no install
    });

    it('offers a global install in a TTY and writes `lumira` on success', async () => {
      const installGlobal = vi.fn(() => true);
      const stdin = createMockStdin(true);
      const promise = install({
        ...baseOpts(), stdin, stdout: createMockStdout(),
        hasGlobalBin: () => false, installGlobal, confirm: async () => true,
      });
      await completeWizard(stdin);
      await promise;
      expect(installGlobal).toHaveBeenCalledOnce();
      expect(readCmd()).toBe('lumira');
    });

    it('falls back to `npx lumira` and warns when the global install fails', async () => {
      const stdin = createMockStdin(true);
      const promise = install({
        ...baseOpts(), stdin, stdout: createMockStdout(),
        hasGlobalBin: () => false, installGlobal: () => false, confirm: async () => true,
      });
      await completeWizard(stdin);
      const output = await promise;
      expect(readCmd()).toBe('npx lumira');
      expect(output).toContain('Global install failed');
    });

    it('falls back to `npx lumira` when the user declines the global install', async () => {
      const installGlobal = vi.fn(() => true);
      const stdin = createMockStdin(true);
      const promise = install({
        ...baseOpts(), stdin, stdout: createMockStdout(),
        hasGlobalBin: () => false, installGlobal, confirm: async () => false,
      });
      await completeWizard(stdin);
      const output = await promise;
      expect(installGlobal).not.toHaveBeenCalled();
      expect(readCmd()).toBe('npx lumira');
      expect(output).toContain('npm i -g lumira'); // tip toward the faster form
    });

    it('migrates a legacy `npx lumira@latest` command to `npx lumira`', async () => {
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'npx lumira@latest', padding: 0 } }));
      const output = await install(baseOpts());
      expect(readCmd()).toBe('npx lumira');
      expect(output).toContain('Upgraded');
      expect(existsSync(backupPath)).toBe(false); // our own command — no backup
    });

    it('upgrades `npx lumira@latest` to the direct `lumira` when a global bin exists', async () => {
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'npx lumira@latest', padding: 0 } }));
      await install({ ...baseOpts(), hasGlobalBin: () => true });
      expect(readCmd()).toBe('lumira');
    });

    it('leaves an already-direct `lumira` command untouched without prompting to install', async () => {
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'lumira', padding: 0 } }));
      const installGlobal = vi.fn(() => true);
      const output = await install({ ...baseOpts(), installGlobal });
      expect(readCmd()).toBe('lumira');
      expect(installGlobal).not.toHaveBeenCalled();
      expect(output).toContain('already configured');
    });

    it('migrates a plugin-cache node path to bare `lumira` when global bin exists', async () => {
      // Regression: `node /plugin-cache/1.8.2/dist/index.js` was mistakenly
      // classified as speed-2 (optimal) and skipped; now it migrates to `lumira`.
      const staleCmd = 'node "/home/u/.claude/plugins/cache/lumira/lumira/1.8.2/dist/index.js"';
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: staleCmd } }));
      const output = await install({ ...baseOpts(), hasGlobalBin: () => true });
      expect(readCmd()).toBe('lumira');
      expect(output).toContain('Upgraded');
    });

    it('does not downgrade or churn an equal `npx lumira` command', async () => {
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'npx lumira', padding: 0 } }));
      const output = await install(baseOpts());
      expect(readCmd()).toBe('npx lumira');
      expect(output).toContain('already configured');
      expect(existsSync(backupPath)).toBe(false);
    });
  });

  // ── settings.json read/merge/backup/atomicity ────────────────────
  describe('settings file handling', () => {
    it('creates settings.json with no backup when none exists', async () => {
      const output = await install(baseOpts());
      expect(existsSync(settingsPath)).toBe(true);
      expect(existsSync(backupPath)).toBe(false);
      expect(output).toContain('Configured');
    });

    it('preserves unrelated keys when settings exists without a statusLine', async () => {
      writeFileSync(settingsPath, JSON.stringify({ hooks: {} }, null, 2));
      await install(baseOpts());
      const data = JSON.parse(readFileSync(settingsPath, 'utf8'));
      expect(data.hooks).toEqual({});
      expect(data.statusLine.command).toBe('npx lumira');
      expect(existsSync(backupPath)).toBe(false);
    });

    it('backs up and replaces a foreign statusLine after confirmation', async () => {
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'other-tool', padding: 0 } }));
      const output = await install(baseOpts());
      expect(existsSync(backupPath)).toBe(true);
      expect(JSON.parse(readFileSync(backupPath, 'utf8')).statusLine.command).toBe('other-tool');
      expect(readCmd()).toBe('npx lumira');
      expect(output).toContain('Backed up');
    });

    it('keeps the permissions of an existing settings.json', async () => {
      writeFileSync(settingsPath, JSON.stringify({ hooks: {} }));
      chmodSync(settingsPath, 0o644);
      await install(baseOpts());
      expect(statSync(settingsPath).mode & 0o777).toBe(0o644);
    });

    it('keeps a stricter mode on an existing settings.json', async () => {
      writeFileSync(settingsPath, JSON.stringify({ hooks: {} }));
      chmodSync(settingsPath, 0o640);
      await install(baseOpts());
      expect(statSync(settingsPath).mode & 0o777).toBe(0o640);
    });

    it.each([[0o666, 0o644], [0o664, 0o644], [0o677, 0o655]])(
      'never leaves settings.json writable by group or others (mode %i becomes %i)', async (before, expected) => {
        writeFileSync(settingsPath, JSON.stringify({ hooks: {} }));
        chmodSync(settingsPath, before);
        await install(baseOpts());
        expect(statSync(settingsPath).mode & 0o777).toBe(expected);
      });

    describe('an explicit layout that overrides the chosen preset', () => {
      const withConfig = (cfg: unknown) => writeFileSync(configPath, JSON.stringify(cfg));

      it('is called out in the install output', async () => {
        withConfig({ preset: 'minimal', layout: 'multiline' });
        const output = await install(baseOpts());
        expect(output).toContain('layout');
        expect(output).toContain('multiline');
        expect(output).toContain('singleline');
      });
      it('is left in config.json untouched', async () => {
        withConfig({ preset: 'minimal', layout: 'multiline' });
        await install(baseOpts());
        expect(JSON.parse(readFileSync(configPath, 'utf8')).layout).toBe('multiline');
      });
      it('is not mentioned when it matches the preset', async () => {
        withConfig({ preset: 'minimal', layout: 'singleline' });
        expect(await install(baseOpts())).not.toContain('overrides');
      });
      it('is not mentioned when there is no explicit layout', async () => {
        withConfig({ preset: 'minimal' });
        expect(await install(baseOpts())).not.toContain('overrides');
      });
    });

    it('creates a new settings.json private to the user', async () => {
      await install(baseOpts());
      expect(statSync(settingsPath).mode & 0o777).toBe(0o600);
    });

    it('keeps the previous backup instead of overwriting it', async () => {
      writeFileSync(backupPath, '{"statusLine":{"command":"first-tool"}}');
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'second-tool', padding: 0 } }));
      const output = await install(baseOpts());
      expect(JSON.parse(readFileSync(backupPath, 'utf8')).statusLine.command).toBe('second-tool');
      expect(readFileSync(`${backupPath}.1`, 'utf8')).toBe('{"statusLine":{"command":"first-tool"}}');
      expect(output).toContain('settings.json.lumira.bak.1');
    });

    it('numbers each further rotated backup instead of reusing a name', async () => {
      writeFileSync(backupPath, 'first');
      writeFileSync(`${backupPath}.1`, 'older');
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'third-tool', padding: 0 } }));
      await install(baseOpts());
      expect(JSON.parse(readFileSync(backupPath, 'utf8')).statusLine.command).toBe('third-tool');
      expect(readFileSync(`${backupPath}.1`, 'utf8')).toBe('older');
      expect(readFileSync(`${backupPath}.2`, 'utf8')).toBe('first');
    });

    it('uninstall restores the statusline the latest install replaced, not an older one', async () => {
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'tool-a', padding: 0 } }));
      await install(baseOpts());
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'tool-b', padding: 0 } }));
      await install(baseOpts());
      uninstall({ settingsPath, homeOverride: dir });
      expect(JSON.parse(readFileSync(settingsPath, 'utf8')).statusLine.command).toBe('tool-b');
    });

    it('says nothing about a rotated backup when there was none to rotate', async () => {
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'tool-a', padding: 0 } }));
      const output = await install(baseOpts());
      expect(output).not.toContain('.bak.');
    });

    it('aborts and keeps the foreign statusLine when replacement is declined', async () => {
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'other-tool', padding: 0 } }));
      const output = await install({ ...baseOpts(), confirm: async () => false });
      expect(readCmd()).toBe('other-tool');
      expect(output).toContain('Aborted');
    });

    it.each([
      ['malformed JSON', 'this is { not valid JSON!!'],
      ['JSON null', 'null'],
      ['a JSON array', '[1,2,3]'],
    ])('refuses to touch a settings.json holding %s', async (_label, contents) => {
      writeFileSync(settingsPath, contents);
      await expect(install(baseOpts())).rejects.toThrow(/settings\.json.*(not valid JSON|not a JSON object).*nothing was changed/s);
      expect(readFileSync(settingsPath, 'utf8')).toBe(contents);
      expect(existsSync(configPath)).toBe(false);
      expect(readdirSync(dir).filter(f => f.endsWith('.bak'))).toHaveLength(0);
    });

    it('stops before writing settings.json when config.json does not parse', async () => {
      const settings = JSON.stringify({ statusLine: { type: 'command', command: 'other-tool', padding: 0 } });
      writeFileSync(settingsPath, settings);
      writeFileSync(configPath, '{ "customWidgets": { ');
      await expect(install(baseOpts())).rejects.toThrow(/config\.json.*not valid JSON/s);
      expect(readFileSync(settingsPath, 'utf8')).toBe(settings);
      expect(readFileSync(configPath, 'utf8')).toBe('{ "customWidgets": { ');
      expect(existsSync(backupPath)).toBe(false);
    });

    it('writes through a symlinked settings.json and keeps the link', async () => {
      const dotfiles = join(dir, 'dotfiles');
      mkdirSync(dotfiles);
      const target = join(dotfiles, 'settings.json');
      writeFileSync(target, JSON.stringify({ hooks: {} }));
      symlinkSync(target, settingsPath);
      await install(baseOpts());
      expect(lstatSync(settingsPath).isSymbolicLink()).toBe(true);
      expect(JSON.parse(readFileSync(target, 'utf8')).statusLine.command).toBe('npx lumira');
    });

    it('writes through a dangling settings.json symlink and keeps the link', async () => {
      const dotfiles = join(dir, 'dotfiles');
      mkdirSync(dotfiles);
      const target = join(dotfiles, 'settings.json');
      symlinkSync(target, settingsPath);
      await install(baseOpts());
      expect(lstatSync(settingsPath).isSymbolicLink()).toBe(true);
      expect(JSON.parse(readFileSync(target, 'utf8')).statusLine.command).toBe('npx lumira');
    });

    it('stops before writing anything when config.json links into a missing directory', async () => {
      const foreign = JSON.stringify({ statusLine: { type: 'command', command: 'other-tool', padding: 0 } });
      writeFileSync(settingsPath, foreign);
      symlinkSync(join(dir, 'missing', 'config.json'), configPath);
      await expect(install(baseOpts())).rejects.toThrow(/symlink .*config\.json.*could not be created/s);
      expect(readFileSync(settingsPath, 'utf8')).toBe(foreign);
      expect(existsSync(backupPath)).toBe(false);
    });

    it.skipIf(process.getuid?.() === 0)('stops before writing anything when config.json links into a read-only directory', async () => {
      const foreign = JSON.stringify({ statusLine: { type: 'command', command: 'other-tool', padding: 0 } });
      writeFileSync(settingsPath, foreign);
      const store = join(dir, 'store');
      mkdirSync(store);
      writeFileSync(join(store, 'config.json'), '{}');
      chmodSync(store, 0o500);
      symlinkSync(join(store, 'config.json'), configPath);
      try {
        await expect(install(baseOpts())).rejects.toThrow(/config\.json.*not writable/s);
        expect(readFileSync(settingsPath, 'utf8')).toBe(foreign);
        expect(existsSync(backupPath)).toBe(false);
      } finally {
        chmodSync(store, 0o700);
      }
    });

    it('creates parent directories that do not exist', async () => {
      const nested = join(dir, 'nested', 'deep', 'settings.json');
      await install({ ...baseOpts(), settingsPath: nested });
      expect(existsSync(nested)).toBe(true);
      expect(JSON.parse(readFileSync(nested, 'utf8')).statusLine.command).toBe('npx lumira');
    });

    it('writes valid JSON atomically and leaves no .lumira.tmp file behind', async () => {
      await install(baseOpts());
      expect(() => JSON.parse(readFileSync(settingsPath, 'utf8'))).not.toThrow();
      expect(readdirSync(dir).filter(f => f.includes('lumira.tmp'))).toHaveLength(0);
    });

    it('strips ANSI escapes from a foreign command in the warning banner', async () => {
      writeFileSync(settingsPath, JSON.stringify({
        statusLine: { type: 'command', command: '\x1b[31mevil\x1b[0m', padding: 0 },
      }));
      const output = await install({ ...baseOpts(), confirm: async () => false });
      expect(output).not.toContain('\x1b[31m');
      expect(output).toContain('evil');
    });
  });

  // ── subagentStatusLine registration (issue #176) ─────────────────
  // Driven via the already-optimal path (statusLine = bare `lumira`) so no
  // command rewrite happens and the only confirm() call is the subagent prompt.
  describe('subagentStatusLine registration', () => {
    const optimalSettings = () =>
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'lumira', padding: 0 } }));
    const readSettings = () => JSON.parse(readFileSync(settingsPath, 'utf8'));

    it('registers `<cmd> subagent` when the user opts in (TTY)', async () => {
      optimalSettings();
      const stdin = createMockStdin(true);
      const promise = install({
        ...baseOpts(), stdin, stdout: createMockStdout(),
        hasGlobalBin: () => true, confirm: async () => true,
      });
      await completeWizard(stdin);
      await promise;
      const s = readSettings();
      expect(s.subagentStatusLine.command).toBe('lumira subagent');
      expect(s.statusLine.command).toBe('lumira'); // main statusLine untouched
    });

    it('does not register when the user declines', async () => {
      optimalSettings();
      const stdin = createMockStdin(true);
      const promise = install({
        ...baseOpts(), stdin, stdout: createMockStdout(),
        hasGlobalBin: () => true, confirm: async () => false,
      });
      await completeWizard(stdin);
      await promise;
      expect(readSettings().subagentStatusLine).toBeUndefined();
    });

    it('leaves no backup and no changed settings when cancelled at the subagent prompt', async () => {
      const foreign = JSON.stringify({ statusLine: { type: 'command', command: 'other-tool', padding: 0 } });
      writeFileSync(settingsPath, foreign);
      const stdin = createMockStdin(true);
      const promise = install({
        ...baseOpts(), stdin, stdout: createMockStdout(),
        hasGlobalBin: () => true,
        confirm: async (q: string) => {
          if (q.includes('subagent')) throw new Error('Cancelled — settings.json was not changed.');
          return true;
        },
      });
      await completeWizard(stdin);
      await expect(promise).rejects.toThrow(/Cancelled/);
      expect(readFileSync(settingsPath, 'utf8')).toBe(foreign);
      expect(existsSync(backupPath)).toBe(false);
    });

    it('never prompts or registers in a non-TTY install', async () => {
      await install(baseOpts());
      expect(readSettings().subagentStatusLine).toBeUndefined();
    });

    it('leaves a foreign subagentStatusLine untouched (never clobbers)', async () => {
      writeFileSync(settingsPath, JSON.stringify({
        statusLine: { type: 'command', command: 'lumira', padding: 0 },
        subagentStatusLine: { type: 'command', command: 'my-own-renderer', padding: 0 },
      }));
      const stdin = createMockStdin(true);
      const promise = install({
        ...baseOpts(), stdin, stdout: createMockStdout(),
        hasGlobalBin: () => true, confirm: async () => true,
      });
      await completeWizard(stdin);
      await promise;
      expect(readSettings().subagentStatusLine.command).toBe('my-own-renderer');
    });
  });

  // ── agent panel by Claude Code version ───────────────────────────
  // 2.1.323 removed subagentStatusLine; the lumira-agentrow mod (2.1.330+) is
  // the replacement. The installer steers by the version `claude --version` gives.
  describe('agent panel by Claude Code version', () => {
    const MOD_LINE = 'claude plugin install lumira-agentrow --marketplace cativo23/lumira';
    const LUMIRA_ROW = { type: 'command', command: 'lumira subagent', padding: 0 };
    const optimalWith = (extra: Record<string, unknown> = {}) =>
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'lumira', padding: 0 }, ...extra }));
    const readSettings = () => JSON.parse(readFileSync(settingsPath, 'utf8'));
    const ttyInstall = async (ccVersion: () => string | undefined, confirm: (q: string) => Promise<boolean>) => {
      const stdin = createMockStdin(true);
      const promise = install({
        ...baseOpts(), stdin, stdout: createMockStdout(), hasGlobalBin: () => true, confirm, ccVersion,
      });
      await completeWizard(stdin);
      return promise;
    };

    it('still offers subagentStatusLine below 2.1.323 and does not mention the mod', async () => {
      optimalWith();
      const asked: string[] = [];
      const output = await ttyInstall(() => '2.1.322', async (q) => { asked.push(q); return true; });
      expect(asked.some((q) => q.includes('subagent'))).toBe(true);
      expect(readSettings().subagentStatusLine.command).toBe('lumira subagent');
      expect(output).not.toContain('lumira-agentrow');
    });

    it('never asks about subagentStatusLine from 2.1.330 and prints the mod install line', async () => {
      optimalWith();
      const asked: string[] = [];
      const output = await ttyInstall(() => '2.1.331', async (q) => { asked.push(q); return true; });
      expect(asked.some((q) => q.includes('subagent'))).toBe(false);
      expect(readSettings().subagentStatusLine).toBeUndefined();
      expect(output).toContain(MOD_LINE);
    });

    it('prints the mod install line in a non-TTY install too', async () => {
      const output = await install({ ...baseOpts(), ccVersion: () => '2.1.330' });
      expect(output).toContain(MOD_LINE);
      expect(readSettings().subagentStatusLine).toBeUndefined();
    });

    it('removes the dead subagentStatusLine lumira registered earlier, and says so', async () => {
      optimalWith({ subagentStatusLine: LUMIRA_ROW });
      const output = await install({ ...baseOpts(), hasGlobalBin: () => true, ccVersion: () => '2.1.331' });
      const s = readSettings();
      expect(s.subagentStatusLine).toBeUndefined();
      expect(s.statusLine.command).toBe('lumira');
      expect(output).toMatch(/Removed subagentStatusLine/);
      expect(output).toContain('2.1.323');
    });

    it('removes it on a first install too, not only when lumira is already optimal', async () => {
      writeFileSync(settingsPath, JSON.stringify({ subagentStatusLine: LUMIRA_ROW }));
      await install({ ...baseOpts(), ccVersion: () => '2.1.331' });
      const s = readSettings();
      expect(s.subagentStatusLine).toBeUndefined();
      expect(s.statusLine.command).toBe('npx lumira');
    });

    it('keeps every other settings key when it removes the dead entry', async () => {
      optimalWith({ subagentStatusLine: LUMIRA_ROW, model: 'opus', permissions: { allow: ['Bash(ls)'] } });
      await install({ ...baseOpts(), hasGlobalBin: () => true, ccVersion: () => '2.1.331' });
      const s = readSettings();
      expect(s.model).toBe('opus');
      expect(s.permissions).toEqual({ allow: ['Bash(ls)'] });
    });

    it('leaves a foreign subagentStatusLine alone even on 2.1.331', async () => {
      optimalWith({ subagentStatusLine: { type: 'command', command: 'my-own-renderer', padding: 0 } });
      await install({ ...baseOpts(), hasGlobalBin: () => true, ccVersion: () => '2.1.331' });
      expect(readSettings().subagentStatusLine.command).toBe('my-own-renderer');
    });

    it('between 2.1.323 and 2.1.329 asks nothing, keeps the old entry and says the mod needs 2.1.330', async () => {
      optimalWith({ subagentStatusLine: LUMIRA_ROW });
      const asked: string[] = [];
      const output = await ttyInstall(() => '2.1.325', async (q) => { asked.push(q); return true; });
      expect(asked.some((q) => q.includes('subagent'))).toBe(false);
      expect(readSettings().subagentStatusLine.command).toBe('lumira subagent');
      expect(output).toContain('2.1.330');
      expect(output).not.toContain(MOD_LINE);
    });

    it('when the version cannot be read asks nothing, keeps the old entry and prints the mod line', async () => {
      optimalWith({ subagentStatusLine: LUMIRA_ROW });
      const asked: string[] = [];
      const output = await ttyInstall(() => undefined, async (q) => { asked.push(q); return true; });
      expect(asked.some((q) => q.includes('subagent'))).toBe(false);
      expect(readSettings().subagentStatusLine.command).toBe('lumira subagent');
      expect(output).toContain(MOD_LINE);
    });

    it('does not rewrite settings.json when there is nothing to change', async () => {
      optimalWith();
      const before = readFileSync(settingsPath, 'utf8');
      await install({ ...baseOpts(), hasGlobalBin: () => true, ccVersion: () => '2.1.331' });
      expect(readFileSync(settingsPath, 'utf8')).toBe(before);
    });

    it('prints the mod line once', async () => {
      optimalWith();
      const output = await install({ ...baseOpts(), hasGlobalBin: () => true, ccVersion: () => '2.1.331' });
      expect(output.split(MOD_LINE).length - 1).toBe(1);
    });

    // What lumira itself writes is `<statusLine command> subagent`; the removal
    // must match that shape, not any command that happens to contain "lumira".
    it.each([
      'lumira subagent',
      'npx lumira subagent',
      'npx -y lumira subagent',
      'npx lumira@1.20.0 subagent',
      'node /usr/lib/node_modules/lumira/dist/index.js subagent',
      'node "/home/u/.claude/plugins/cache/lumira/lumira/1.21.0/dist/index.js" subagent',
      'node "${CLAUDE_PLUGIN_ROOT}/dist/index.js" subagent',
    ])('removes the entry lumira wrote in the shape %j', async (command) => {
      optimalWith({ subagentStatusLine: { type: 'command', command, padding: 0 } });
      await install({ ...baseOpts(), hasGlobalBin: () => true, ccVersion: () => '2.1.331' });
      expect(readSettings().subagentStatusLine).toBeUndefined();
    });

    it.each([
      '/home/lumira/bin/my-renderer',
      'my-lumira-fork subagent',
      'lumira-other subagent',
      'echo lumira subagent',
      'lumira subagent --verbose',
      'node /opt/tool/dist/index.js subagent',
      'node /home/me/lumira-notes/dist/index.js subagent',
      'sh -c "lumira subagent"',
    ])('never removes a command that only mentions lumira: %j', async (command) => {
      optimalWith({ subagentStatusLine: { type: 'command', command, padding: 0 } });
      const output = await install({ ...baseOpts(), hasGlobalBin: () => true, ccVersion: () => '2.1.331' });
      expect(readSettings().subagentStatusLine.command).toBe(command);
      expect(output).not.toMatch(/Removed subagentStatusLine/);
    });

    it('leaves a subagentStatusLine that is not an object alone', async () => {
      optimalWith({ subagentStatusLine: 'lumira subagent' });
      await install({ ...baseOpts(), hasGlobalBin: () => true, ccVersion: () => '2.1.331' });
      expect(readSettings().subagentStatusLine).toBe('lumira subagent');
    });

    it('does not ask claude for its version when the user declines to replace a foreign statusline', async () => {
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'other-tool', padding: 0 } }));
      const ccVersion = vi.fn(() => '2.1.331');
      const output = await install({ ...baseOpts(), confirm: async () => false, ccVersion });
      expect(output).toContain('Aborted');
      expect(ccVersion).not.toHaveBeenCalled();
    });

    it('does not ask claude for its version when settings.json is unreadable', async () => {
      writeFileSync(settingsPath, '{ not json');
      const ccVersion = vi.fn(() => '2.1.331');
      await expect(install({ ...baseOpts(), ccVersion })).rejects.toThrow();
      expect(ccVersion).not.toHaveBeenCalled();
    });

    it('asks claude for its version once per install', async () => {
      optimalWith();
      const ccVersion = vi.fn(() => '2.1.331');
      await install({ ...baseOpts(), hasGlobalBin: () => true, ccVersion });
      expect(ccVersion).toHaveBeenCalledTimes(1);
    });
  });

  describe('refreshInterval', () => {
    const readSettings = () => JSON.parse(readFileSync(settingsPath, 'utf8'));

    it('writes refreshInterval into statusLine when set in config', async () => {
      writeFileSync(configPath, JSON.stringify({ refreshInterval: 5 }));
      await install(baseOpts());
      expect(readSettings().statusLine.refreshInterval).toBe(5);
    });

    it('omits refreshInterval from statusLine when not set in config', async () => {
      await install(baseOpts());
      expect(readSettings().statusLine.refreshInterval).toBeUndefined();
    });

    it('never writes refreshInterval into subagentStatusLine, even when configured', async () => {
      writeFileSync(configPath, JSON.stringify({ refreshInterval: 5 }));
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'lumira', padding: 0 } }));
      const stdin = createMockStdin(true);
      const promise = install({
        ...baseOpts(), stdin, stdout: createMockStdout(),
        hasGlobalBin: () => true, confirm: async () => true,
      });
      await completeWizard(stdin);
      await promise;
      const s = readSettings();
      expect(s.statusLine.refreshInterval).toBe(5);
      expect(s.subagentStatusLine.refreshInterval).toBeUndefined();
    });

    it('updates refreshInterval on an already-optimal statusLine (re-run after editing config)', async () => {
      writeFileSync(configPath, JSON.stringify({ refreshInterval: 10 }));
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'lumira', padding: 0 } }));
      await install({ ...baseOpts(), hasGlobalBin: () => true });
      expect(readSettings().statusLine.refreshInterval).toBe(10);
    });

    it('preserves a manually-set refreshInterval in settings.json when config.json does not manage it', async () => {
      // No config.json refreshInterval at all — lumira must not treat "unmanaged"
      // as "remove it" and silently delete a value the user added by hand.
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'lumira', padding: 0, refreshInterval: 5 } }));
      await install({ ...baseOpts(), hasGlobalBin: () => true });
      expect(readSettings().statusLine.refreshInterval).toBe(5);
    });

    it('preserves a manually-set refreshInterval when upgrading to a faster resolved command', async () => {
      // Existing statusLine is lumira but on the slower `npx lumira` form (speed 1),
      // and a global bin is now available so the installer upgrades it to the bare
      // `lumira` binary (speed 3). config.json has no refreshInterval of its own —
      // the manually-set value in settings.json must survive the rewrite.
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'npx lumira', padding: 0, refreshInterval: 5 } }));
      await install({ ...baseOpts(), hasGlobalBin: () => true });
      const s = readSettings().statusLine;
      expect(s.command).toBe('lumira');
      expect(s.refreshInterval).toBe(5);
    });

    it('preserves other statusLine fields when only refreshInterval changes', async () => {
      writeFileSync(configPath, JSON.stringify({ refreshInterval: 7 }));
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'lumira', padding: 2, unrelatedField: 'x' } }));
      await install({ ...baseOpts(), hasGlobalBin: () => true });
      const s = readSettings().statusLine;
      expect(s.refreshInterval).toBe(7);
      expect(s.padding).toBe(2);
      expect(s.unrelatedField).toBe('x');
    });

    it('does not rewrite settings.json when nothing changed (no-op re-run)', async () => {
      writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'lumira', padding: 0 } }));
      const before = readFileSync(settingsPath, 'utf8');
      await install({ ...baseOpts(), hasGlobalBin: () => true });
      expect(readFileSync(settingsPath, 'utf8')).toBe(before);
    });
  });
});

describe('uninstall', () => {
  let dir: string;
  let settingsPath: string;
  let backupPath: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'lumira-test-'));
    settingsPath = join(dir, 'settings.json');
    backupPath = join(dir, 'settings.json.lumira.bak');
  });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it('lists older rotated backups it leaves behind', () => {
    writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'lumira', padding: 0 } }));
    writeFileSync(backupPath, JSON.stringify({ statusLine: { type: 'command', command: 'tool-b', padding: 0 } }));
    writeFileSync(`${backupPath}.1`, '{}');
    writeFileSync(`${backupPath}.2`, '{}');
    const output = uninstall({ settingsPath, homeOverride: dir });
    expect(output).toContain('settings.json.lumira.bak.1');
    expect(output).toContain('settings.json.lumira.bak.2');
    expect(existsSync(`${backupPath}.1`)).toBe(true);
    expect(existsSync(`${backupPath}.2`)).toBe(true);
  });

  it('says nothing about backups when there are no rotated ones', () => {
    writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'lumira', padding: 0 } }));
    writeFileSync(backupPath, JSON.stringify({ statusLine: { type: 'command', command: 'tool-b', padding: 0 } }));
    expect(uninstall({ settingsPath, homeOverride: dir })).not.toContain('.bak.');
  });

  it('ignores files that only look like rotated backups', () => {
    writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'lumira', padding: 0 } }));
    writeFileSync(`${backupPath}.old`, '{}');
    writeFileSync(`${backupPath}.1x`, '{}');
    expect(uninstall({ settingsPath, homeOverride: dir })).not.toContain('.bak.');
  });

  it('restores from backup when backup exists', () => {
    const backup = { statusLine: { type: 'command', command: 'old-tool', padding: 0 }, hooks: {} };
    const current = { statusLine: { type: 'command', command: 'npx lumira@latest', padding: 0 }, hooks: {} };
    writeFileSync(backupPath, JSON.stringify(backup, null, 2));
    writeFileSync(settingsPath, JSON.stringify(current, null, 2));
    const output = uninstall({ settingsPath });
    const data = JSON.parse(readFileSync(settingsPath, 'utf8'));
    expect(data.statusLine.command).toBe('old-tool');
    expect(existsSync(backupPath)).toBe(false);
    expect(output).toContain('Restored');
  });

  it('restores only the statusline keys from the backup, keeping edits made after install', () => {
    const backup = {
      statusLine: { type: 'command', command: 'old-tool', padding: 0 },
      subagentStatusLine: { type: 'command', command: 'old-agents', padding: 0 },
      hooks: {},
    };
    const current = {
      statusLine: { type: 'command', command: 'lumira', padding: 0 },
      subagentStatusLine: { type: 'command', command: 'lumira subagent', padding: 0 },
      hooks: { Stop: [{ hooks: [{ type: 'command', command: 'notify' }] }] },
      permissions: { allow: ['Bash(ls)'] },
    };
    writeFileSync(backupPath, JSON.stringify(backup, null, 2));
    writeFileSync(settingsPath, JSON.stringify(current, null, 2));
    uninstall({ settingsPath });
    const data = JSON.parse(readFileSync(settingsPath, 'utf8'));
    expect(data.statusLine.command).toBe('old-tool');
    expect(data.subagentStatusLine.command).toBe('old-agents');
    expect(data.hooks).toEqual(current.hooks);
    expect(data.permissions).toEqual(current.permissions);
    expect(existsSync(backupPath)).toBe(false);
  });

  it('removes the lumira subagent hook when the backup had none', () => {
    const backup = { statusLine: { type: 'command', command: 'old-tool', padding: 0 } };
    const current = {
      statusLine: { type: 'command', command: 'lumira', padding: 0 },
      subagentStatusLine: { type: 'command', command: 'lumira subagent', padding: 0 },
    };
    writeFileSync(backupPath, JSON.stringify(backup, null, 2));
    writeFileSync(settingsPath, JSON.stringify(current, null, 2));
    uninstall({ settingsPath });
    const data = JSON.parse(readFileSync(settingsPath, 'utf8'));
    expect(data.statusLine.command).toBe('old-tool');
    expect(data.subagentStatusLine).toBeUndefined();
  });

  it('keeps the backup when settings.json cannot be read, so a later uninstall can still restore it', () => {
    const backup = { statusLine: { type: 'command', command: 'old-tool', padding: 0 } };
    writeFileSync(backupPath, JSON.stringify(backup, null, 2));
    writeFileSync(settingsPath, '{ broken');
    expect(() => uninstall({ settingsPath })).toThrow(/not valid JSON.*nothing was changed/s);
    expect(readFileSync(settingsPath, 'utf8')).toBe('{ broken');
    expect(existsSync(backupPath)).toBe(true);
  });

  it('says nothing changed, and does not rewrite the file, when lumira is not configured', () => {
    const backup = { statusLine: { type: 'command', command: 'old-tool', padding: 0 } };
    const contents = '{"statusLine":{"type":"command","command":"my-own-renderer"}}';
    writeFileSync(backupPath, JSON.stringify(backup));
    writeFileSync(settingsPath, contents);
    const output = uninstall({ settingsPath });
    expect(output).toContain('not configured');
    expect(output).not.toContain('Restored');
    expect(readFileSync(settingsPath, 'utf8')).toBe(contents);
  });

  it('leaves a foreign statusLine alone', () => {
    const current = { statusLine: { type: 'command', command: 'my-own-renderer', padding: 0 } };
    writeFileSync(settingsPath, JSON.stringify(current, null, 2));
    uninstall({ settingsPath });
    const data = JSON.parse(readFileSync(settingsPath, 'utf8'));
    expect(data.statusLine.command).toBe('my-own-renderer');
  });

  it('reports a settings.json holding JSON null as an error, without a TypeError', () => {
    writeFileSync(settingsPath, 'null');
    expect(() => uninstall({ settingsPath })).toThrow(/is not a JSON object/);
    expect(readFileSync(settingsPath, 'utf8')).toBe('null');
  });

  it('removes both lumira-owned keys (statusLine + subagentStatusLine) when no backup exists', () => {
    const current = {
      statusLine: { type: 'command', command: 'npx lumira@latest', padding: 0 },
      subagentStatusLine: { type: 'command', command: 'lumira subagent', padding: 0 },
      hooks: {},
    };
    writeFileSync(settingsPath, JSON.stringify(current, null, 2));
    const output = uninstall({ settingsPath });
    const data = JSON.parse(readFileSync(settingsPath, 'utf8'));
    expect(data.statusLine).toBeUndefined();
    expect(data.subagentStatusLine).toBeUndefined();
    expect(data.hooks).toEqual({});
    expect(output).toContain('Removed');
  });

  it('preserves a foreign subagentStatusLine on uninstall', () => {
    const current = {
      statusLine: { type: 'command', command: 'lumira', padding: 0 },
      subagentStatusLine: { type: 'command', command: 'my-own-renderer', padding: 0 },
    };
    writeFileSync(settingsPath, JSON.stringify(current, null, 2));
    uninstall({ settingsPath });
    const data = JSON.parse(readFileSync(settingsPath, 'utf8'));
    expect(data.statusLine).toBeUndefined();
    expect(data.subagentStatusLine.command).toBe('my-own-renderer');
  });

  it('prints message when no settings file exists', () => {
    const output = uninstall({ settingsPath });
    expect(output).toContain('Nothing to uninstall');
  });

  it('keeps a corrupt backup, so the previous statusline can still be recovered by hand', () => {
    const current = { statusLine: { type: 'command', command: 'npx lumira@latest', padding: 0 } };
    writeFileSync(settingsPath, JSON.stringify(current, null, 2));
    writeFileSync(backupPath, 'this is not valid JSON!!!');
    const output = uninstall({ settingsPath });
    expect(output).toContain('corrupt');
    expect(output).toContain(backupPath);
    expect(readFileSync(backupPath, 'utf8')).toBe('this is not valid JSON!!!');
    const data = JSON.parse(readFileSync(settingsPath, 'utf8'));
    expect(data.statusLine).toBeUndefined();
  });

  it('keeps a backup it did not restore from', () => {
    const backup = { statusLine: { type: 'command', command: 'old-tool', padding: 0 } };
    const current = {
      statusLine: { type: 'command', command: 'my-own-renderer', padding: 0 },
      subagentStatusLine: { type: 'command', command: 'lumira subagent', padding: 0 },
    };
    writeFileSync(backupPath, JSON.stringify(backup));
    writeFileSync(settingsPath, JSON.stringify(current));
    uninstall({ settingsPath });
    const data = JSON.parse(readFileSync(settingsPath, 'utf8'));
    expect(data.subagentStatusLine).toBeUndefined();
    expect(data.statusLine.command).toBe('my-own-renderer');
    expect(existsSync(backupPath)).toBe(true);
  });

  it('treats an empty backup as corrupt and keeps it', () => {
    const current = { statusLine: { type: 'command', command: 'lumira', padding: 0 } };
    writeFileSync(settingsPath, JSON.stringify(current));
    writeFileSync(backupPath, '');
    const output = uninstall({ settingsPath });
    expect(output).toContain('corrupt');
    expect(existsSync(backupPath)).toBe(true);
  });

  it('reports a settings.json it cannot read as unreadable, not as invalid JSON', () => {
    mkdirSync(settingsPath);
    expect(() => uninstall({ settingsPath })).toThrow(/could not be read/);
  });

  it('leaves no .lumira.tmp file after successful uninstall', () => {
    const current = { statusLine: { type: 'command', command: 'npx lumira@latest', padding: 0 }, hooks: {} };
    writeFileSync(settingsPath, JSON.stringify(current, null, 2));
    uninstall({ settingsPath });
    const leftover = readdirSync(dir).filter(f => f.includes('lumira.tmp'));
    expect(leftover).toHaveLength(0);
  });
});

describe('install — wizard integration', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lumira-wizard-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  async function flush() { await new Promise((r) => setImmediate(r)); }

  it('writes config.json with wizard result after wizard completes', async () => {
    const settingsPath = join(dir, 'settings.json');
    const configPath = join(dir, 'config.json');
    const stdin = createMockStdin(true);
    const stdout = createMockStdout();

    const promise = install({
      settingsPath, configPath,
      confirm: async () => true,
      stdin, stdout,
      // Stub bin detection so a TTY install never shells out to `npm i -g`.
      hasGlobalBin: () => false,
      installGlobal: () => true,
    });

    // defaults: preset=balanced, theme=(none), icons=nerd
    await flush(); stdin.pressKey('return');
    await flush(); stdin.pressKey('return');
    await flush(); stdin.pressKey('return');

    await promise;
    const cfg = JSON.parse(readFileSync(configPath, 'utf8'));
    expect(cfg).toEqual({ preset: 'balanced', icons: 'nerd' });
  });

  it('skips wizard and writes defaults when stdin is not a TTY', async () => {
    const settingsPath = join(dir, 'settings.json');
    const configPath = join(dir, 'config.json');
    const stdin = createMockStdin(false);

    const output = await install({
      settingsPath, configPath,
      confirm: async () => true,
      stdin,
      hasGlobalBin: () => false,
      installGlobal: () => true,
    });

    const cfg = JSON.parse(readFileSync(configPath, 'utf8'));
    expect(cfg).toEqual({ preset: 'balanced', icons: 'nerd' });
    expect(output).toContain('Non-interactive');
  });

  it('preserves an existing preset/theme/icons on a non-TTY re-install instead of resetting to defaults', async () => {
    const settingsPath = join(dir, 'settings.json');
    const configPath = join(dir, 'config.json');
    writeFileSync(configPath, JSON.stringify({ preset: 'full', theme: 'tokyo-night', icons: 'emoji' }));
    const stdin = createMockStdin(false);

    const output = await install({
      settingsPath, configPath,
      confirm: async () => true,
      stdin,
      hasGlobalBin: () => false,
      installGlobal: () => true,
    });

    const cfg = JSON.parse(readFileSync(configPath, 'utf8'));
    expect(cfg.preset).toBe('full');
    expect(cfg.theme).toBe('tokyo-night');
    expect(cfg.icons).toBe('emoji');
    expect(output).toContain('Non-interactive');
  });

  it('aborts cleanly when user Escs — no settings.json, no config.json', async () => {
    const settingsPath = join(dir, 'settings.json');
    const configPath = join(dir, 'config.json');
    const stdin = createMockStdin(true);

    const promise = install({ settingsPath, configPath, confirm: async () => true, stdin });
    await flush();
    stdin.pressKey('escape');

    const output = await promise;
    expect(existsSync(settingsPath)).toBe(false);
    expect(existsSync(configPath)).toBe(false);
    expect(output.toLowerCase()).toContain('cancel');
  });

  it('preserves unrelated keys when config.json already has user edits', async () => {
    const configPath = join(dir, 'config.json');
    writeFileSync(configPath, JSON.stringify({ display: { tokens: false } }));
    const settingsPath = join(dir, 'settings.json');
    const stdin = createMockStdin(false);

    await install({ settingsPath, configPath, confirm: async () => true, stdin, hasGlobalBin: () => false, installGlobal: () => true });
    const cfg = JSON.parse(readFileSync(configPath, 'utf8'));
    expect(cfg.display).toEqual({ tokens: false });
    expect(cfg.preset).toBe('balanced');
  });
});

describe('install — skill dual install for Qwen', () => {
  let tmpHome: string;
  let claudeHome: string;
  let qwenHome: string;

  beforeEach(() => {
    tmpHome = mkdtempSync(join(tmpdir(), 'lumira-home-'));
    claudeHome = join(tmpHome, '.claude');
    qwenHome = join(tmpHome, '.qwen');
    mkdirSync(claudeHome, { recursive: true });
  });
  afterEach(() => { rmSync(tmpHome, { recursive: true, force: true }); });

  it('installs skill only under .claude when ~/.qwen/ does not exist', async () => {
    const settingsPath = join(claudeHome, 'settings.json');
    const configPath = join(tmpHome, 'config.json');
    const stdin = createMockStdin(false);

    await install({
      settingsPath, configPath,
      confirm: async () => true,
      stdin,
      homeOverride: tmpHome,
      hasGlobalBin: () => false,
      installGlobal: () => true,
    });

    expect(existsSync(join(claudeHome, 'skills', 'lumira', 'SKILL.md'))).toBe(true);
    expect(existsSync(join(qwenHome, 'skills', 'lumira', 'SKILL.md'))).toBe(false);
  });

  it('installs skill under both .claude and .qwen when ~/.qwen/ exists', async () => {
    mkdirSync(qwenHome, { recursive: true });
    const settingsPath = join(claudeHome, 'settings.json');
    const configPath = join(tmpHome, 'config.json');
    const stdin = createMockStdin(false);

    const output = await install({
      settingsPath, configPath,
      confirm: async () => true,
      stdin,
      homeOverride: tmpHome,
      hasGlobalBin: () => false,
      installGlobal: () => true,
    });

    expect(existsSync(join(claudeHome, 'skills', 'lumira', 'SKILL.md'))).toBe(true);
    expect(existsSync(join(qwenHome, 'skills', 'lumira', 'SKILL.md'))).toBe(true);
    // Qwen-detection notice appears in summary
    expect(output.toLowerCase()).toContain('qwen');
  });

  it('uninstall removes skill from both destinations', () => {
    mkdirSync(join(claudeHome, 'skills', 'lumira'), { recursive: true });
    writeFileSync(join(claudeHome, 'skills', 'lumira', 'SKILL.md'), 'dummy');
    mkdirSync(join(qwenHome, 'skills', 'lumira'), { recursive: true });
    writeFileSync(join(qwenHome, 'skills', 'lumira', 'SKILL.md'), 'dummy');

    const settingsPath = join(claudeHome, 'settings.json');
    writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'npx lumira@latest' } }));

    uninstall({ settingsPath, homeOverride: tmpHome });

    expect(existsSync(join(claudeHome, 'skills', 'lumira', 'SKILL.md'))).toBe(false);
    expect(existsSync(join(qwenHome, 'skills', 'lumira', 'SKILL.md'))).toBe(false);
  });

  it('uninstall cleans up empty skills/ parent dir when no other skills remain', () => {
    mkdirSync(join(claudeHome, 'skills', 'lumira'), { recursive: true });
    writeFileSync(join(claudeHome, 'skills', 'lumira', 'SKILL.md'), 'dummy');

    const settingsPath = join(claudeHome, 'settings.json');
    writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'npx lumira@latest' } }));

    uninstall({ settingsPath, homeOverride: tmpHome });

    expect(existsSync(join(claudeHome, 'skills', 'lumira'))).toBe(false);
    expect(existsSync(join(claudeHome, 'skills'))).toBe(false);
  });

  it('uninstall preserves skills/ parent dir when other skills exist', () => {
    mkdirSync(join(claudeHome, 'skills', 'lumira'), { recursive: true });
    writeFileSync(join(claudeHome, 'skills', 'lumira', 'SKILL.md'), 'dummy');
    mkdirSync(join(claudeHome, 'skills', 'other-skill'), { recursive: true });
    writeFileSync(join(claudeHome, 'skills', 'other-skill', 'SKILL.md'), 'keep me');

    const settingsPath = join(claudeHome, 'settings.json');
    writeFileSync(settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'npx lumira@latest' } }));

    uninstall({ settingsPath, homeOverride: tmpHome });

    expect(existsSync(join(claudeHome, 'skills', 'lumira'))).toBe(false);
    expect(existsSync(join(claudeHome, 'skills', 'other-skill', 'SKILL.md'))).toBe(true);
  });
});
