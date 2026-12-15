#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { realpathSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { readStdin as defaultReadStdin, StdinParseError } from './stdin.js';
import { parseGitStatus } from './parsers/git.js';
import { parseTranscript } from './parsers/transcript.js';
import { getTokenSpeed } from './parsers/token-speed.js';
import { getMemoryInfo } from './parsers/memory.js';
import { getGsdInfo } from './parsers/gsd.js';
import { getMcpInfo } from './parsers/mcp.js';
import { getLayoutCols, getTermCols } from './utils/terminal.js';
import { loadConfig, mergeCliFlags } from './config.js';
import { render, needsTranscript } from './render/index.js';
import { resolveIcons } from './render/icons.js';
import { EMPTY_TRANSCRIPT } from './types.js';
import { normalize, payloadCwd } from './normalize.js';
const defaultDeps = {
    readStdin: () => defaultReadStdin(process.stdin),
    parseGit: (cwd) => parseGitStatus(cwd),
    parseTranscript: (path) => parseTranscript(path, { diskCacheDir: join(homedir(), '.cache', 'lumira', 'transcripts') }),
    getTokenSpeed: (ctx, sessionId) => getTokenSpeed(ctx, undefined, sessionId),
    getMemoryInfo: () => getMemoryInfo(),
    getGsdInfo: (cwd) => getGsdInfo(cwd),
    getMcpInfo: (cwd) => getMcpInfo(cwd),
    getTermCols: () => getTermCols(),
};
/**
 * Build the stdin envelope passed to user-written custom commands (issue #143).
 *
 * Keep this contract minimal and forward-compatible: the `lumira.version`
 * field is the API version a user-script can branch on, and only fields with
 * a stable meaning are exposed. Anything more would couple user scripts to
 * lumira's internal normalisation. Documented as the user-facing contract
 * for the Custom Command widget.
 */
function buildStdinEnvelope(input, n) {
    const envelope = {
        lumira: { version: 1, platform: n.platform },
        model: n.model,
        cwd: n.cwd,
        context_window: input.context_window ?? null,
        cost: 'cost' in input ? input.cost ?? null : null,
        git: { branch: n.gitBranch ?? null },
    };
    return JSON.stringify(envelope);
}
export async function main(overrides = {}) {
    const deps = { ...defaultDeps, ...overrides };
    const configLoader = deps.loadConfig ?? loadConfig;
    const config = mergeCliFlags(configLoader(), process.argv);
    const input = await deps.readStdin();
    const cwd = payloadCwd(input);
    const rawCols = deps.getTermCols();
    const isTTY = !!(process.stdout.columns || process.stderr.columns);
    const cols = getLayoutCols(rawCols, isTTY);
    const normalizedInput = normalize(input);
    // Parsing a long transcript costs hundreds of ms of CPU on every tick, so
    // skip it when no widget that will render reads it.
    const wantsTranscript = !!input.transcript_path && needsTranscript(normalizedInput.platform, config, cols);
    const [git, transcript] = await Promise.all([
        deps.parseGit(cwd),
        wantsTranscript ? deps.parseTranscript(input.transcript_path) : Promise.resolve(EMPTY_TRANSCRIPT),
    ]);
    const tokenSpeed = deps.getTokenSpeed(input.context_window, normalizedInput.sessionId);
    const memory = deps.getMemoryInfo();
    const gsd = config.gsd ? deps.getGsdInfo(cwd) : null;
    const mcp = deps.getMcpInfo(cwd);
    const icons = resolveIcons(config.icons);
    // Custom command outputs (issue #143). The parser is async because it reads
    // the on-disk cache + may spawn a detached refresh helper, but it is
    // designed to return immediately (no network or process waits). Defensive
    // catch: any unexpected error degrades to no custom segments rather than
    // breaking the entire statusline render.
    const configFilePath = join(homedir(), '.config', 'lumira', 'config.json');
    const customCommands = config.customCommands?.enabled
        ? await import('./parsers/custom-commands.js')
            .then(m => m.getCustomCommandOutputs({
            config: config.customCommands,
            stdin: buildStdinEnvelope(input, normalizedInput),
            configFilePath,
        }))
            .catch(() => [])
        : [];
    return render({ input: normalizedInput, git, transcript, tokenSpeed, memory, gsd, mcp, cols, config, icons, customCommands });
}
// Run when invoked directly.
// Resolve through realpath to handle npx symlinks.
function isDirectRun() {
    if (!process.argv[1])
        return false;
    try {
        const self = realpathSync(fileURLToPath(import.meta.url)).replace(/\.js$/, '');
        const invoked = realpathSync(process.argv[1]).replace(/\.js$/, '');
        return self === invoked;
    }
    catch {
        return false;
    }
}
function getVersion() {
    try {
        // Assumes this file lives at dist/index.js — one level below package.json.
        const packageJsonPath = join(dirname(fileURLToPath(import.meta.url)), '../package.json');
        const pkg = JSON.parse(readFileSync(packageJsonPath, 'utf-8'));
        return pkg.version ?? 'unknown';
    }
    catch {
        return 'unknown';
    }
}
export function helpText(version) {
    return `lumira v${version}

Usage: lumira [command]

Commands:
  install       Interactive setup wizard
  uninstall     Remove statusline configuration
  stats [path]  Show session statistics
  themes        Browse and preview themes
  widget        Manage custom widgets (alias: custom)
  subagent      Deprecated: Claude Code 2.1.323+ ignores subagentStatusLine; use the lumira-agentrow mod

Options:
  --help, -h    Show this help
  --version, -v Print version

Run lumira with no arguments to render the statusline (requires Claude Code stdin).
`;
}
function printHelp() {
    process.stdout.write(helpText(getVersion()));
}
// install/uninstall change settings.json, so a help flag anywhere after them
// must show help rather than run them.
const SETTINGS_COMMANDS = new Set(['install', 'uninstall']);
export function cliCommand(argv) {
    const cmd = argv[2];
    if (cmd && SETTINGS_COMMANDS.has(cmd) && argv.slice(3).some(a => a === '--help' || a === '-h'))
        return '--help';
    return cmd;
}
if (isDirectRun()) {
    const cmd = cliCommand(process.argv);
    if (cmd === '--help' || cmd === '-h') {
        printHelp();
        process.exit(0);
    }
    else if (cmd === '--version' || cmd === '-v') {
        process.stdout.write(`${getVersion()}\n`);
        process.exit(0);
    }
    else if (cmd === 'install') {
        const configPath = join(homedir(), '.config', 'lumira', 'config.json');
        import('./installer.js').then(m => m.install({ configPath })).then(o => process.stdout.write(o)).catch(e => {
            process.stderr.write(`Install error: ${e.message}\n`);
            process.exitCode = 1;
        });
    }
    else if (cmd === 'uninstall') {
        import('./installer.js').then(m => process.stdout.write(m.uninstall())).catch(e => {
            process.stderr.write(`Uninstall error: ${e.message}\n`);
            process.exitCode = 1;
        });
    }
    else if (cmd === 'themes') {
        import('./commands/themes.js').then(m => {
            const r = m.runThemesCommand(process.argv, process.stdout.columns);
            if (r.stdout)
                process.stdout.write(r.stdout);
            if (r.stderr)
                process.stderr.write(r.stderr);
            if (r.exitCode !== 0)
                process.exit(r.exitCode);
        }).catch(e => {
            process.stderr.write(`Themes error: ${e.message}\n`);
            process.exit(1);
        });
    }
    else if (cmd === 'stats') {
        import('./commands/stats.js').then(m => m.runStatsCommand(process.argv, process.stdout.columns)).then(r => {
            if (r.stdout)
                process.stdout.write(r.stdout);
            if (r.stderr)
                process.stderr.write(r.stderr);
            if (r.exitCode !== 0)
                process.exit(r.exitCode);
        }).catch(e => {
            process.stderr.write(`Stats error: ${e.message}\n`);
            process.exit(1);
        });
    }
    else if (cmd === 'widget' || cmd === 'custom') {
        import('./commands/widget.js').then(m => m.runWidgetCommand(process.argv)).then(r => {
            if (r.output)
                process.stdout.write(r.output);
            if (r.exitCode !== 0)
                process.exit(r.exitCode);
        }).catch(e => {
            process.stderr.write(`Widget command error: ${e.message}\n`);
            process.exit(1);
        });
    }
    else if (cmd === 'subagent') {
        // CC's subagentStatusLine hook: reads the tasks JSON from its own stdin and
        // emits one JSON line per row. Degrades to empty output on any error so a
        // bad payload never breaks CC's agent panel.
        import('./commands/subagent.js').then(m => m.runSubagentCommand()).then(r => {
            if (r.stdout)
                process.stdout.write(r.stdout);
            if (r.stderr)
                process.stderr.write(r.stderr);
            if (r.exitCode !== 0)
                process.exit(r.exitCode);
        }).catch(() => process.exit(0));
    }
    else if (cmd === '__custom-refresh') {
        // Internal: invoked by the renderer as a detached child to refresh a
        // single custom command's cache entry without keeping the renderer's
        // event loop refed. Reads the spec JSON from its own stdin.
        import('./commands/custom-refresh.js').then(m => m.runCustomRefreshFromStdin()).then(() => process.exit(0)).catch(() => process.exit(0));
    }
    else if (cmd !== undefined) {
        process.stderr.write(`Unknown command: ${cmd}. Run with --help for usage.\n`);
        process.exit(1);
    }
    else {
        main().then(o => process.stdout.write(o)).catch(e => { if (!(e instanceof StdinParseError))
            process.stderr.write(`Statusline error: ${e.message}\n`); });
    }
}
//# sourceMappingURL=index.js.map