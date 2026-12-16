# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- **An explicit `layout` in `config.json` is no longer overwritten by `preset`.** The preset ran after the layout was read and replaced it, so `{"preset": "minimal", "layout": "multiline"}` rendered single-line. The preset now only supplies the default layout.
- **A preset flag (`--minimal`, `--balanced`, `--full`, `--preset=`) now replaces the preset it overrides.** Applying one over another left the first one's toggles behind, so `--full` on a minimal config still hid most widgets. The flag starts from the default toggles, which also means it overrides toggles set in `config.json`; the context thresholds are kept.
- **`lumira stats` no longer shows another session by accident.** The `[path]` in the help text was ignored, and `--session-id` with no value was dropped, so both silently printed the newest session and exited 0. A path (or `--session-id=<id>`) now selects that transcript, and a bare or empty `--session-id` (an unset shell variable), a second path, or a path together with the flag is an error.
- **`lumira install` keeps the permissions of `settings.json`.** The atomic write always produced a 0600 file, so a 0644 settings file was silently tightened on every install and uninstall. An existing file keeps its mode, except that group/other write bits are dropped (`statusLine.command` is executed); a new one is still created private.
- **`lumira install` no longer overwrites an earlier `settings.json.lumira.bak`.** A second install that replaced a different foreign statusline copied over the first backup, losing the original. The older backup is now kept as `settings.json.lumira.bak.1`, `.2`, … (the install output says so) and the newest stays at the plain name, so `uninstall` restores the statusline the latest install replaced.
- **`npx lumira install` no longer mistakes its own cache for a global install.** npx puts its cache `.bin` on `PATH`, so `which lumira` succeeded and the installer wrote the bare `lumira` command with nothing installed; the statusline then died silently once the run ended. Paths inside an `_npx` directory are ignored, so it falls back to `npx lumira` (or offers the global install).

## [1.25.0] - 2026-12-15

### Fixed

- **A `STATE.md` saved with Windows (CRLF) line endings no longer loses its frontmatter.** The GSD line dropped the milestone, status and progress for those files.
- **The token-speed readout is kept per session.** Two Claude Code sessions open at once used to overwrite each other's last sample and show a blank or wrong speed.
- **A hostile `.mcp.json` or `.planning/STATE.md` can't freeze the statusline.** A symlink to `/dev/zero` or a named pipe in a repo made lumira read forever; those files are now opened without blocking and must be regular files of at most 256 KB (a larger one is ignored).
- **The temp cache (`/tmp/lumira-<uid>`) is only used when it belongs to you and isn't writable by others or a symlink.** Otherwise lumira skips it instead of trusting a directory another local user could have created. The git branch read back from that cache is sanitised too.
- **A runaway task list no longer turns off transcript resume.** Past 4 MiB of task text the oldest tasks are trimmed from the checkpoint instead of the checkpoint being skipped (which re-parsed 50K lines on every refresh); numeric `TaskUpdate` ids still land on the right task. `LUMIRA_DEBUG=1` now logs both the trim and any checkpoint skipped for size.
- **Custom widget output can't smuggle terminal escapes past the filter anymore.** Stripping ran a single pass, so `a\x1b[2\x1b[0mJb` came out as a live clear-screen; BEL, backspace and the C1 `0x9b` introducer also survived. Output, config `label`/`description`/tier `icon` and `lumira widget test` now strip repeatedly (capped, so hostile nesting can't stall a refresh) and drop leftover control characters; tabs become spaces and emoji joiners are kept. `lumira widget list`, `test` and `logs` no longer echo escapes from a pasted command or a cached widget output either. `ansi: true` widgets are passed through untouched, by design.
- **Powerline segments no longer show a background gap after coloured text.** Pace, the 7d projection and coloured custom widgets ended with a full reset that also cleared the segment background; every reset form (`0`, `00`, empty, `0;31`, `1;0`) and `49` now only resets text styling and restores the segment colour.
- **A custom widget that hits its output cap is shown, cut off, instead of disappearing.** Reaching `maxBytes` stopped the command with a signal, which was reported as a failure and hidden by `onError: "hide"`. It now renders what fit, ending in `…` (so a `valueMap` never matches a half-read number), whether the command dies from the stop signal or exits 143 after catching it (a failure exit code from the command itself still counts as a failure, though one that exits at the very moment it is stopped can be reported as the cut-off success). A command that exits while a leftover background process still holds its output now reports its real result after a moment instead of hanging until the timeout (leftover processes in the command's own process group are stopped; one that detached with `setsid` is left running).
- **`lumira widget test` is closer to the real statusline.** It refuses to run while `config.json` is world-writable, pipes the same stdin shape the widgets receive (with placeholder values, since there is no live Claude Code payload), and says when the output was truncated. `widget enable`/`disable` save `config.json` through a uniquely named temp file and a rename, so an interrupted write can't corrupt it and a planted `config.json.tmp` is never written through.

## [1.24.0] - 2026-12-15

### Changed

- **Lumira now declares Node 22 or later (`engines.node` is `>=22`, was `>=18`).** Node 18 and 20 are out of support, and the test tooling (vitest 5) no longer runs below Node 22.12. npm only warns when `engines` isn't met, but lumira is no longer tested on Node 18 or 20. CI now runs the tests on Node 22 and 24.
- **The release workflow refuses a tag that doesn't match `package.json`, and CI fails when `dist/` is out of date with `src/`.** `dist/` is committed and loaded by the plugin, so a stale build would have shipped old code. Test tooling moved to vitest 5, which clears the three moderate `npm audit` findings (dev dependencies only).

## [1.23.0] - 2026-12-15

### Changed

- **BREAKING: `CLAUDE_CODE_AUTO_COMPACT_WINDOW` is a token count, like Claude Code's own** (`200000`, `200k`, `1M`; plain numbers below 100K read as 100K and are capped at the model's window). Lumira used to read it as a fill percentage from 1 to 100, which Claude Code never meant: `60` now means a 100K window, not 60%. This only matters if you set the variable somewhere Claude Code does not see, such as a wrapper script around `lumira` — set where Claude Code reads it, Claude Code was already treating `60` as 100K. If you did that, unset it; Claude Code 2.1.336+ already tells lumira the real window. The `k` and `M` suffixes need Claude Code 2.1.304 or later; before that, `200k` was read as 100K.
- **`lumira subagent` is marked deprecated in `--help`.** Claude Code 2.1.323 and later ignore `subagentStatusLine`; the `lumira-agentrow` mod replaces it. The command still works for older Claude Code versions.

### Fixed

- **A long session no longer freezes the tools, todos and agents lines.** Past 50,000 transcript lines lumira stopped reading for the rest of the session. It now reads up to 50,000 lines per refresh and resumes from its on-disk checkpoint, so a long session catches up over a few refreshes (two refreshes for a 60,000-line session, three for 120,000 in testing); until then those lines show an older state. Checkpoints written by earlier versions keep working. This needs a writable `~/.cache/lumira`; without it lumira still reads only the first 50,000 lines (`LUMIRA_DEBUG=1` says so).
- **A cache directory lumira can't write to no longer blanks the statusline.** A file sitting where `/tmp/lumira-<uid>` should be, or an unwritable `/tmp`, made the git and token-speed readers fail and left only `Statusline error`. The cache is an optimisation, so a failed write is now silent.
- **A todo or task id that isn't a string, and long non-ASCII text, no longer stop the transcript checkpoint from loading.** Either one made lumira re-read the whole transcript on every refresh, undoing the v1.21.0 CPU fix for that session.
- **`lumira stats` says when it counted only part of a long transcript.** It stops at 50,000 lines to stay quick but used to present the partial totals as the whole session; the text output now ends with a note and `--json` carries `"truncated": true`.
- **The ⚠ compact warning now lights before Claude Code really compacts.** Claude Code 2.1.334 started rolling out a default compaction window of about 400K tokens on current 1M models (and you can set your own with `/autocompact`), so compaction happens at roughly 37% of the full window and the old fixed 79–84% band never showed. Lumira recovers the compaction window from `used_percentage` (relative to that window since Claude Code 2.1.336) and lights the glyph in the ~10K tokens before `window − 33K`. The 33K buffer is inferred from the docs' 367K-on-400K and 967K-on-1M, not a documented constant. Because that percentage is a rounded integer, the glyph can show up to about 5K tokens early, and up to about 3K past the trigger. Sessions whose window changes mid-session (for example, resuming a long conversation) may flicker for one refresh. See "Compact warning" in the README.
- **Known limits.** (1) On Claude Code before 2.1.336 lumira cannot see the window and keeps the old 84% rule, which is wrong for 1M models: on 2.1.334–2.1.335 the glyph never lights before compaction, and on older versions it lights far too early. (2) The context bar's colour tiers (65% / 78%) still measure the full window, so on a 400K or 500K window the bar can be green, and the `/compact?` hint absent, while `⚠` is lit. Treat `⚠` as the signal there.
- **The installer's `which`/`where lumira` probe and `npm install -g lumira` now run from the home directory,** so a `lumira` or `npm` binary planted in the current directory can't win the lookup on Windows. Same hardening `claude --version` already had.

## [1.22.1] - 2026-11-24

### Fixed

- **The README's "What's new" banner is current again.** It still said v1.18.0 after four releases; it now leads with the agent panel mod. The npm page shows the README of the published package, so this release is what brings it there. A test now fails the release PR of a minor or major version if the banner is behind.

## [1.22.0] - 2026-11-24

### Added

- **A mod for the agent panel: `lumira-agentrow`.** Claude Code 2.1.323 removed the `subagentStatusLine` setting, so `lumira subagent` no longer changes anything there. Claude Code 2.1.330 added a replacement, a mod that draws each subagent row, and lumira now ships one as a second plugin in its marketplace: `claude plugin install lumira-agentrow --marketplace cativo23/lumira`. Each row shows the agent type, model and effort, the description, how long it has been running (only while it runs), what its own requests have cost, and how full its context is (green, yellow from 60 %, red from 85 %). An optional token trend (`sparkline`, off by default) shows whether the agent is still climbing. Turn pieces off with a `subagentRow` block of booleans in `~/.config/lumira/config.json`; the mod rereads the file when it changes and follows your `icons` setting (ASCII glyphs with `none`). Reading its pieces is in the README's Subagent rows section.

### Changed

- **`lumira install` and `/lumira:setup` follow your Claude Code version for the agent panel.** The installer used to offer `subagentStatusLine`, which Claude Code 2.1.323 removed and now warns about. It now runs `claude --version`: before 2.1.323 it offers the key as before; from 2.1.330 it removes the `subagentStatusLine` entry lumira itself registered earlier (only the exact `<command> subagent` shape the installer writes), leaves any other one alone, even one that mentions lumira, and prints the `lumira-agentrow` install line (it prints it, never runs it, because that install asks its own questions); between 2.1.323 and 2.1.329, or when the version can't be read, it changes nothing and says the mod needs 2.1.330 or prints the line. `/lumira:setup` mentions the mod the same way and still never touches `subagentStatusLine`. `lumira subagent` itself is unchanged and keeps working on older Claude Code.

## [1.21.0] - 2026-11-13

### Fixed

- **A long session no longer costs a full transcript read on every refresh.** Each refresh is a new process, so lumira re-parsed the whole session transcript every time: 2.7 s of CPU at 120 MB, about 0.7 s at 17 MB. It now keeps a checkpoint per transcript in `~/.cache/lumira/transcripts/` (directory 0700, files 0600, newest 20 kept) and, on the next refresh, reads only the bytes appended since. A statusline refresh on a 120 MB session drops to about 0.23 s of CPU, whether the file is idle or still growing, and a full parse is about 2.5x faster too. The checkpoint is discarded and the file re-parsed if the transcript was replaced or rewritten, is smaller than before, or the checkpoint is corrupt or from another lumira version. A line Claude Code is still writing is picked up once it is complete. To bound the file, it keeps the last 200 tool calls and 50 agents (plus any still running), far more than the statusline shows.
- **Lumira no longer parses the whole session transcript when nothing on screen uses it.** Every refresh starts a new process, so the transcript cache never carried over and a long session was re-read on every tick: about 2.7 s of CPU for a 120 MB transcript. The minimal layout (the `minimal` preset, a narrow terminal on `auto`, or Qwen) only reads the transcript for the tools, agents and todos line, so with those three off it now skips the parse: 2.7 s down to about 0.2 s. The multiline layout still parses it, because line 1 shows the active todo and line 2 the compaction count and effort.
- **The git status cache now survives a 5 s refresh.** Its 5 s lifetime equalled the refresh interval, so almost every tick spawned `git` twice. It now lasts 15 s, so staged and modified counts and the branch can be up to 15 s behind.
- **Lumira loads only what a render needs.** The installer, setup wizard, themes browser, stats and widget commands, and the custom-command runner were imported on every statusline tick. They now load on demand, about 30 ms less CPU per tick.
- **Lines 3 and 4 no longer wrap the statusline in a busy session.** The classic tools/agents/todos line and the GSD line had no width check, so two running tools, four tool groups, an agent and todos made line 3 about 100 cells wide and it wrapped at 80 cols. Line 3 now drops pieces in priority order, the same way the powerline style does: custom widgets first, then completed tool groups (least-used first), the second running tool, the agent count and the todo progress. The tool running right now is the last thing to go and is shortened rather than dropped. Line 4 drops custom widgets, then shortens or hides the GSD task, and keeps the `/gsd:update` and stale-hooks warnings, switching them to a short form (`⚠ stale hooks`, `⚠ dev install`) on a narrow terminal, and down to just their `⬆` / `⚠` glyphs on a very narrow one, rather than dropping them. A piece that has to be shortened keeps its colours. The minimal layout gets the same fit.
- **Japanese and Korean text is measured at its real width.** Hiragana, Katakana and Hangul counted as one cell per character, so a todo, branch or session name in those scripts made the line wrap; halfwidth katakana counted as two. Widths now follow Unicode's East Asian Wide and Fullwidth ranges, including Tangut and the historic kana blocks, with the ambiguous-width characters still counted as one cell, as in 1.20.0.
- **Turning off the context bar no longer hides the right-hand widgets of line 2.** With `contextBar: false` and nothing else on the left, line 2 disappeared, taking the vim mode, effort, thinking and fast-mode badges with it.
- **A malformed field in the Claude Code or Qwen payload no longer blanks the statusline.** A missing `session_id`, or a `cwd`, `version`, vim mode, session name or model name that isn't a string, threw inside the sanitizer and the statusline printed nothing but an error. Those fields now degrade to empty. A Qwen payload without `context_window` crashed the same way and now renders without a window size. A lines-changed count that isn't a number (it rendered as `+[object Object]`, or passed an escape sequence through to the terminal) now counts as zero. A transcript tool call whose file path, pattern or command isn't a string (it blanked the statusline with `str.replace is not a function`) now shows the tool without a target, malformed tool names and todo items are skipped, and a malformed agent type shows as `unknown`.
- **A rate-limit reset time that isn't a number no longer shows `NaN%`.** A `resets_at` given as a string rendered `NaN%` on line 2; any `resets_at` that isn't a finite number is now ignored, so the pace badge and countdown are hidden instead.

## [1.20.1] - 2026-10-15

### Fixed

- **Git change counts when the first change is unstaged.** If the first line of `git status` was an unstaged edit (` M file`), lumira counted it as staged and showed one modified file fewer — in a repo whose only change was an unstaged edit, the statusline read 1 staged, 0 modified. The command output lost its leading space before parsing; now only the trailing newline is removed.
- **`lumira install` no longer overwrites a `settings.json` or `config.json` it can't parse.** A hand edit with a trailing comma used to be replaced by a fresh file with no backup, losing your permissions, hooks and env (or your custom widgets and display toggles). The installer now stops before writing anything, names the file and the JSON error, and exits 1.
- **`lumira uninstall` keeps the changes you made after installing.** It used to copy the pre-install backup back over `settings.json`, undoing every permission, hook or env edit since. It now restores only `statusLine` and `subagentStatusLine` (or removes them), and only while they still point at lumira — a statusline you set up after lumira is left alone. A corrupt backup is kept instead of deleted, so the previous statusline can still be recovered by hand.
- **`lumira install --help` and `lumira uninstall --help` show help.** Only the first argument was checked, so they ran the command and edited `settings.json`.
- **`lumira install` and `lumira uninstall` exit 1 when they fail.** Errors were printed with exit code 0, so scripts couldn't detect them. This includes a `settings.json` that can't be read or isn't valid JSON, which uninstall now reports and leaves untouched.
- **A non-interactive install no longer hangs on the "Replace with lumira?" prompt.** With another statusline configured and stdin closed (CI, a pipe), the prompt never answered and the install exited silently. Closed stdin now counts as "no"; a piped `y` still confirms. Ctrl+C at any installer prompt cancels the install without changing `settings.json` or `config.json` (a global `npm i -g lumira` you already accepted stays installed).
- **A symlinked `settings.json` or `config.json` stays a symlink.** Writing replaced the link with a plain file, detaching it from a dotfiles repo; lumira now writes to the link's target, even when that target doesn't exist yet (its directory must exist; otherwise the install stops and names the link). If the target is read-only (for example a home-manager link into `/nix/store`), the install now stops with exit 1 before changing anything, instead of replacing the link.

## [1.20.0] - 2026-10-15

### Added

- **Agent type and model in subagent rows.** `lumira subagent` now shows each subagent's type (`Explore`, `general-purpose`, your custom agents — CC's `agentType`, ≥ 2.1.293) and model family (`haiku`, `sonnet`, `opus`) as columns aligned across the visible rows: `󱎫 Explore  haiku  reviewing auth module · 15k tok · running`. Claude Code's own row shows the type, so replacing the row used to hide it — parallel agents with similar descriptions were indistinguishable. The model is new: CC's default row doesn't show it. On narrow rows the description gives way first, then the model, then the type. Payloads without these fields render exactly as before.

### Changed

- **Docs: how to read the prompt cache badge.** The README has a dedicated section — when each state appears, what the numbers mean (the miss count and tokens are session totals; the cause is the latest miss's), and what to do about it. The lumira skill and `docs/configuration.md` now list every `display.*` toggle.

### Fixed

- **Symbol widths.** lumira counted every character in the symbol blocks (U+2300–24FF, 25A0–25FF, 2600–27BF, 2B00–2BFF) as two cells, but terminals draw most of them — `✓ ○ ◐ ⚠ ⬆ ▶` — in one. Lines reserved a cell per symbol they didn't use: the right side of `justified` lines ended short of the edge, and segments were dropped as "too wide" when they fit. Hardest hit was powerline's `compatible` style (the automatic fallback without a Nerd Font), whose `▶` separator was counted double — at 120 columns its first line now shows ~23 more cells of content. Only the genuinely wide symbols (`✅ ⚡ ⭐ ⌛ …`) still count as two, and a symbol followed by VS16 (`⚠️`, `⏱️`) counts as two since that requests emoji presentation. Terminals set to draw East Asian *ambiguous* characters wide (some CJK setups) will see `○ ◐ ▶` take two cells, which lumira now counts as one.
- **Subagent rows: `killed` state.** A subagent you stop now shows a yellow `—` and `killed`, instead of the raw status with no glyph. `failed` keeps rendering as an error.
- **Subagent rows: untrusted text.** Strings from the subagent payload (description, agent type, model, name) are stripped of terminal control characters before rendering, and a non-string field no longer throws mid-render (which dropped lumira's styling for every row).

## [1.19.0] - 2026-10-15

### Added

- **Prompt cache badge.** Reads the `prompt_cache` object CC ≥ 2.1.251 sends to the statusline and surfaces it only when there's something to act on: `❄ 8m · 103k` when the cache is about to go cold (last 10 minutes of a 1h TTL, last minute of a 5m one), `❄ cold · 103k` once it has, and `miss ×2 · 203k · model changed` for five minutes after a cache miss, unless the cache is already cold or about to be — those take precedence (`❄` stands for the Nerd Font snowflake; emoji mode shows 🧊). The token figure is what the next request re-caches if you let it go cold (`recache_tokens_if_cold`); on a miss it is the session's cumulative re-cache total. The countdown needs a `refreshInterval` of 60s or faster in lumira's own config, transcribed to `settings.json` by `lumira install` — CC only re-renders on events, so without a timer the badge shows the clock time the cache expires (`❄ 14:26 · 103k`) instead of a number that would freeze. Miss causes CC doesn't document yet (e.g. `model_changed`, seen live) are shown as-is. Toggle: `display.promptCache` (on in `full`/`balanced`, off in `minimal`). Independent of `cacheMetrics`, which measures the current turn — both can show after a miss.

## [1.18.1] - 2026-09-23

### Fixed

- **7-day quota exhaustion warning no longer fires on a false positive right after the weekly reset.** `willExhaustBefore` was a zero-margin check (`usedPct > elapsedPct`) against a purely linear pace — right after reset, `elapsedPct` starts near 0, so a single heavy session (e.g. 11h burning 11% of the 7d quota) surfaced a "~29h to exhaustion" alarm even after the session had already ended. Now requires a 5-point margin over linear pace, a 25% usage floor, and at least 10% of the window elapsed before the warning can fire — early bursts no longer get extrapolated across the whole week.

## [1.18.0] - 2026-08-25

### Added

- **Custom Widgets** — rebrand of Custom Commands with real new capability: an optional `valueMap` field maps a widget's numeric output to an icon/color per range (`{ "lt": 60, "icon": "🟢" }`, ...), same idea as the built-in rate-limit battery glyph, applied to your own data. New `description` field documents a widget in `lumira widget list` so a widget pasted from someone else's config explains itself — a widget is a single, self-contained JSON object, copy-paste-shareable with no import/registry step. `customCommands`/`lumira custom` remain permanent, silent aliases for `customWidgets`/`lumira widget` — no existing config breaks. See [docs/custom-widgets.md](docs/custom-widgets.md), including 4 ready-to-copy example widgets.

### Fixed

- **Custom widget `label` is now sanitized like command output.** A `label` containing a raw newline or ANSI escape used to break the statusline exactly like unsanitized command stdout did before an earlier fix — found while building the widgets feature. Labels are now stripped of ANSI and collapsed to a single line, capped at 24 chars.

## [1.17.1] - 2026-08-25

### Fixed

- **Custom Commands no longer splits the statusline when a command's output ends in a newline.** Virtually every CLI tool (`uptime -p`, `git status`, etc.) emits a trailing `\n` by convention — the custom-commands pipeline cached that raw output verbatim, so it landed inside a segment meant to render on a single line and visibly broke it in two. Trailing/embedded newlines (`\r`, `\n`, `\v`, `\f`) are now collapsed to spaces and the ends trimmed, both when a fresh result is cached and when an existing entry is rendered — so an entry cached before this fix isn't stuck broken until its next refresh.

## [1.17.0] - 2026-08-25

### Added

- **Fast mode badge.** CC sends top-level `fast_mode: boolean` when Opus is running at 2.5x output speed (premium pricing). New `⚡fast` badge on line2/powerline, gated by `display.fastMode` (on by default), same self-gating pattern as the thinking indicator (PR #178).

## [1.16.2] - 2026-08-25

### Fixed

- **PR widget now recognizes GitLab merge requests.** `pr.{number,url,reviewState}` is shared between GitHub PRs and GitLab MRs, but the widget always rendered `#N` regardless of platform. Now derives the prefix from `pr.url`'s path shape — `/pull/` → `#N`, `/-/merge_requests/` → `!N` — so self-hosted GitLab instances are detected correctly even when the hostname doesn't say "gitlab" (a hostname check alone can't tell those apart). Matches Claude Code's own UI. Affects both classic (`line2.ts`) and powerline renderers.

## [1.16.1] - 2026-08-13

### Fixed

- **`lumira install` no longer resets `preset`/deletes `theme` on a non-interactive reinstall.** Running `install` with piped/non-TTY stdin (e.g. following the v1.16.0 docs to enable `refreshInterval`) unconditionally overwrote `preset` to `balanced` and deleted any existing `theme` from `config.json`, regardless of what the user had configured. The non-TTY path now preserves the existing `preset`/`icons`/`theme` and only falls back to defaults for fields that were genuinely unset.

## [1.16.0] - 2026-08-13

### Added

- **`refreshInterval` config support.** New top-level `config.json` key, transcribed by `lumira install` into `statusLine.refreshInterval` in `settings.json` (Claude Code re-runs the status line on a fixed timer instead of only on session events, keeping time-based data like the clock and quota projection fresh during idle sessions). Only applies to the main `statusLine` — never to `subagentStatusLine`, since the agent panel already updates on token-stream events. Removing the key from `config.json` does not remove it from `settings.json` once transcribed — see README for the manual-edit workaround.
- **`footerLinksRegexes` documented in README.** Native Claude Code feature (no lumira code involved) — documented for discoverability.

### Changed

- **`worktreeBreadcrumb` grouped with git-identity in line 1** — moved next to `branch`/`repo` instead of standing alone, and its powerline priority raised from 22.5 to 60.5 (extends PR #185's git-identity grouping). This is a deliberate tradeoff scoped to a narrow terminal-width window (~55–65 cols): the breadcrumb now survives longer than the `directory` segment, but evicts before `repo`. It does **not** affect line 2 (context bar, tokens, cost) — those are a separate, independent eviction pool. Decision: worktree origin (`↳ branch`) has no other on-screen source, while the directory name is usually visible elsewhere (shell prompt, terminal title), so losing the latter first in a cramped terminal is the lower-cost tradeoff.

### Fixed

- **Installer no longer silently deletes a manually-set `refreshInterval` on upgrade.** The `existingIsLumira` fast-path (upgrading to a faster resolved command, e.g. `npx lumira` → `lumira`) rebuilt `statusLine` from scratch and dropped `refreshInterval` whenever `config.json` didn't manage the field — contradicting the documented "undefined means don't touch it" contract. The upgrade path now preserves an existing `refreshInterval` when `config.json` doesn't specify one.

## [1.15.1] - 2026-07-14

### Documentation

- Synced docs with the v1.15.0 changes: the README "What's new" banner was refreshed (it had been frozen at v1.9.0 and never mentioned v1.10–v1.15), the obsolete "What's next → v1.0" note was removed (v1.0 shipped long ago), and the `/lumira` configuration skill (`skills/lumira/SKILL.md`) now documents the `line1Align` field with an example. No runtime code changed.

## [1.15.0] - 2026-07-14

### Added

- **`line1Align` config (`"justified" | "packed"`, default `"justified"`).** New top-level key controlling line-1 horizontal layout in the classic renderer. `"justified"` is the current behavior (left cluster pinned to the start, right cluster to the end, gap between). `"packed"` chains every segment tightly to the left except the version string, which stays pinned to the true right edge — the same idiom line 2 uses for its right-anchored indicators — removing the large mid-line gap on wide terminals. Defaults preserve existing output byte-for-byte. On a terminal too narrow to fit the version, it drops whole rather than truncating (accepted tradeoff, matches ccstatusline/starship/oh-my-posh). Powerline already packs left-to-right, so this is classic-only.

### Changed

- **Line 1 groups the repo segment next to branch, before directory.** `branch` and `repo` are both git-identity (position in the DAG + which remote it tracks); the local `directory` is orthogonal filesystem context. Rendering order is now `branch → repo → directory` in both classic and powerline renderers, and the powerline repo segment's priority was bumped above directory so git identity survives narrow-terminal eviction a step longer. (#185)
- **Layout-cols headroom factor raised from 0.9 to 1.0 when stdout is non-TTY.** The statusline now uses the full detected terminal width. The previous 10% reservation assumed Claude Code appends chrome (separators, gutters) to the statusline's own row; inspecting a real render disproved that — CC's own hints ("bypass permissions …", "PR #…", "← for agents") render on a separate line below the statusline, never on its row. So the reserved 10% never held anything, showing up only as empty space at the far-right edge. Dropping it is safe because every renderer that treats `cols` as a width budget already subtracts a proven 4-column margin internally (`fitSegments` for line1/line2, `renderPowerline` for the powerline lines); that `-4` bug-fix margin is untouched.

### Fixed

- **Box Drawing glyphs now count as a single cell in `displayWidth`.** The wide-glyph range `0x2300–0x257F` swept in the Box Drawing block (`U+2500–U+257F`), whose glyphs are all single-cell — including `│` (`U+2502`), lumira's default segment separator (`SEP`). Every separated line was over-counted by one cell per separator, so right-anchored content drew short of the true edge, and lines with different separator counts (line 1 vs line 2) misaligned relative to each other — visible once `line1Align: "packed"` pinned the version to the edge. The range now stops at `0x24FF`, so alignment matches the real drawn width.

## [1.14.0] - 2026-06-29

### Added

- **Subagent status-line renderer (`lumira subagent`).** Implements Claude Code's `subagentStatusLine` hook (CC ≥ 2.1.x): reads the visible subagents from stdin and emits one styled row each — a state glyph (running/done/error), the agent identifier, and its token count — honoring the user's theme, `icons`, and `colors.mode`, truncated to the width CC budgets. Rows are identified by `description`: CC reports every Task subagent as the generic `type: "local_agent"` with no `name` (verified by capturing the real payload), so the description is the only distinguishing field. The fallback `name → meaningful type → description → id` still surfaces a real name/type when CC provides one. Degrades to empty output on any unreadable/malformed payload so a bad render never breaks the agent panel; `LUMIRA_DEBUG=1` logs the raw payload to stderr. (#182)
- **Opt-in `subagentStatusLine` installer registration.** `lumira install` offers to register the hook alongside the main statusLine (interactive and consented only; it never overwrites a foreign `subagentStatusLine`). `uninstall` removes it only when it points at lumira. (#182)

## [1.13.0] - 2026-06-29

### Added

- **Repo identity segment.** When Claude Code exposes `workspace.repo` (`{host, owner, name}`, parsed from the origin remote), line1 renders an `owner/name` segment after the directory breadcrumb, wrapped in an OSC 8 hyperlink to the repo on its host. Present in both classic and powerline modes. New `repo` nerd glyph (`U+EA62`). Toggle via `display.repo` — on for `full`/`balanced`, off for `minimal`. host/owner/name are sanitized and strict-pattern validated before the link is built. (#181)
- **`workspace.git_worktree` fallback.** The worktree breadcrumb now falls back to `workspace.git_worktree` (which CC populates for any git worktree) when the top-level `worktree.name` is absent, so the breadcrumb renders in worktree sessions that aren't started with `--worktree`. (#181)

### Fixed

- **Auto-compact warning threshold calibrated 80 → 84.** The `nearAutoCompact` glyph fired ~4pp too early. Calibrated by capturing the live statusline payload through a real auto-compaction on CC v2.1.193: the last render before context dropped was `166177/200000 = 83.09%`. Set to 84 so the warning window `[79, 84)` covers the real ~83.1% trigger. (#181)

### Docs

- Documented the Nerd Fonts v3.0+ recommendation (newer Material Design Icons codepoints render as blank/tofu on older font builds) and the repo identity segment. (#181)

## [1.12.2] - 2026-06-29

### Fixed

- **Extended thinking badge is now actually visible.** The nerd-font glyph was `nf-md-brain` (`U+F1824`), which renders faint or as a near-blank cell in many Nerd Fonts, and the badge was dimmed on top of that — so the indicator shipped in v1.12.0 was effectively invisible in practice. The nerd set now uses `U+F09D1`, and the badge is rendered in the theme's magenta instead of `dim`, so the extended-thinking state reads at a glance. Emoji (`💭`) and ascii sets unchanged. (#180)

### Changed

- **Lightning/cache-hit indicator uses a real nerd glyph in nerd mode.** The nerd icon set previously used the `⚡` emoji even in nerd mode; it now uses `U+F140B` for visual consistency with the rest of the nerd glyphs. Emoji mode still uses `⚡`. (#180)

## [1.12.1] - 2026-06-29

### Fixed

- **`lumira install` no longer skips migration of stale plugin-cache paths.** After `npm install -g lumira@latest`, re-running `lumira install` would leave the statusline pointing at the old `node /plugin-cache/X.Y.Z/dist/index.js` path instead of migrating it to the bare `lumira` binary. The installer now distinguishes the bare `lumira` binary (always current) from version-pinned node paths (may be stale) and correctly migrates the latter when the global bin is available. (#179)

## [1.12.0] - 2026-06-26

### Added

- **Extended thinking indicator.** When Claude Code ≥ 2.1.x sends `thinking.enabled: true`, lumira now renders a 💭 badge (nerd font: `󱠤`) on line2 and powerline-line2, positioned after the effort level widget. The badge is self-gating — invisible when the field is absent (CC < 2.1.x) or `false`. Configurable via `display.thinking`; on by default for `full` and `balanced` presets, off for `minimal`. (#178)

## [1.11.0] - 2026-06-26

### Added

- **PR review state widget.** When Claude Code ≥ 2.1.145 sends a `pr` payload, lumira surfaces the open PR number, review state (`approved` / `pending` / `changes_requested` / `draft`), and an OSC 8 hyperlink to the PR page on both classic and powerline renderers. URL scheme is validated (https-only); review state is gated against an allowlist; `number` must be a positive integer — full security validation at the normalize boundary. (#177)

## [1.10.0] - 2026-06-14

### Added

- **GSD Core: plan progress within the phase.** Parses `Plan: X of Y in current phase` (and the bare `X of Y` form) from STATE.md (gsd-core ≥ 1.4.x) and appends it to the phase scene as `pX/Y` — e.g. `auth (3/5) p2/9`. `Plan: —` (not started) is skipped. Surfaces plan-level granularity that GSD's own statusline leaves unrendered. (#172)
- **GSD Core: resume-point indicator.** Parses `Resume file:` from STATE.md and shows a cyan `↩` glyph on line 4 when an active resume point exists; `Resume file: None` is treated as absent. (#172)
- **Competitive comparison in the README.** New "How lumira compares" section with a feature-by-feature head-to-head against the other Claude Code statuslines, plus a full `docs/competitive-comparison.md` breakdown. (#173)

### Notes

- The milestone progress bar deliberately keeps reading GSD's frontmatter `percent` verbatim. gsd-core already computes it as `min(completed_plans/total_plans, completed_phases/total_phases)` — already plan-based — so lumira mirrors it rather than recomputing, with a guard test pinning the behavior.

## [1.9.1] - 2026-06-14

### Added

- **`--help` / `-h` and `--version` / `-v` flags.** Print usage and version to stdout and exit 0. Unknown commands now print an error to stderr and exit 1 instead of falling through to the render path. (#166)
- **GSD update indicator detects `@opengsd/gsd-core` (≥ 1.4.x).** Reads the new per-package update-check cache at `~/.cache/gsd/gsd-update-check-opengsd-gsd-core.json`, so users migrated from `get-shit-done-cc` to gsd-core still see the ⬆ update cue. (#170)

### Fixed

- **Context bar no longer jitters between turns.** `realUsedPercentage` excluded `output_tokens` from the numerator — they are per-turn and reset each call, making the bar jump down at the start of every turn. Context fill is determined by what was read, not output. (#167)
- **`CLAUDE_CODE_AUTO_COMPACT_WINDOW` rejects non-integers.** Switched from `parseInt` (which silently truncated `75.5` → `75`) to `Number()` + `Number.isInteger()`. (#167)
- **Transcript stats no longer inflate counts 2–4×.** Duplicate JSONL message IDs were double-counting tokens and cost; usage/cost are now gated on first occurrence of each message ID. (#168)
- **`/lumira:setup` no longer overwrites an existing config.** The skill now guards with an explicit `test -f` check before writing `~/.config/lumira/config.json`. (#169)
- **Removed unsupported `homepage` field from the plugin manifest** that triggered marketplace warnings. (#165)

## [1.9.0] - 2026-06-14

### Added

- **Claude Code plugin marketplace support.** lumira can now be installed without npm via the Claude Code plugin system: `/plugin marketplace add cativo23/lumira`. After install, run `/lumira:setup` — the new activation skill reads the plugin cache path from `~/.claude/plugins/installed_plugins.json` and writes `statusLine.command` to `~/.claude/settings.json` pointing to the bundled binary. No `npm install` required. The `dist/` directory is now committed to git so the plugin system can use the binary directly from the cloned repo. A `scripts/bump-plugin-version.mjs` npm `version` lifecycle hook keeps `.claude-plugin/*.json` versions in sync with `package.json` on every release. (#162)

## [1.8.2] - 2026-06-02

### Fixed

- **Installer writes a fast per-render command instead of `npx lumira@latest`.** The `statusLine.command` runs on every statusline refresh, and `npx lumira@latest` re-resolved "latest" from the npm registry each time (~600ms, cold ~1.3s) — ~10× slower than running the compiled binary directly (~60ms). `npx lumira install` now resolves the fastest available form: it writes the direct `lumira` binary when a global install exists, offers to `npm i -g lumira` in an interactive terminal (falling back to cached `npx lumira` if declined or non-interactive), and **migrates** existing `npx lumira@latest` setups to the faster form on re-install. Never downgrades a command that's already direct. (#160)

## [1.8.1] - 2026-06-02

### Fixed

- **GSD integration brought to parity with GSD 1.42.3.** lumira's GSD widget had drifted behind GSD's own statusline. It now mirrors GSD's lifecycle/progress format: parses `active_phase`, `next_action`/`next_phases`, and the nested `progress` block, and renders GSD's scenes (active phase, next action, milestone complete) plus a milestone progress bar. Stale-hooks and dev-install warnings are surfaced (`⚠ stale hooks — run /gsd:update`), and the update indicator (`⬆ /gsd:update`) now shows in **any** project — gated on GSD's update-check cache, not on the presence of a `.planning/STATE.md`. (#158)

### Changed

- **GSD support is on by default.** Mirroring GSD's own always-on statusline, the GSD widget no longer requires `--gsd`. It self-gates: with no `.planning/STATE.md` and no update-check cache it renders nothing, so non-GSD users see no change, and the `minimal`/single-line layout never reaches it. The milestone progress bar is rendered without brackets so it reads distinctly from the line-2 context bar. (#158)

## [1.8.0] - 2026-05-28

### Added

- **Compaction counter widget** — line 2 renders `⊙ N` next to the context bar, counting how many times the session transcript has been compacted (auto + manual). Pairs with the auto-compact proximity glyph ⚠ to show both "how close to the next compaction" and "how many already happened". Computed inside the existing mtime-cached transcript parser (no extra I/O). Self-gating: renders nothing at zero. Toggled via `display.compactionCount` (default `true` in `full`/`balanced`; `false` in `minimal`). (#154)

### Fixed

- **Flaky git cache test** — `tests/parsers/git.test.ts` no longer fails intermittently when a prior run's on-disk TTL cache survives; the test now forces a cache miss so the write path is deterministic. Dev-only, no user-facing change. (#155)

## [1.7.0] - 2026-05-28

### Added

- **Added-dirs badge** — line 1 now renders `+N dirs` when `workspace.added_dirs` is non-empty. Color escalates to orange at ≥5 new directories. Self-gating: renders nothing when the field is absent or zero. Toggled via `display.addedDirs` (default `true` in `full`/`balanced`; `false` in `minimal`). Closes [#129](https://github.com/cativo23/lumira/issues/129).
- **Worktree origin-branch breadcrumb** — during native `--worktree` sessions, line 1 renders `↳ <branch>` when `worktree.original_branch` differs from the current branch. Gives at-a-glance context of which base branch the worktree tracks. Toggled via `display.worktreeBreadcrumb` (default `true` in `full`/`balanced`; `false` in `minimal`). Renders nothing when not in a worktree session or when origin matches current. Closes [#130](https://github.com/cativo23/lumira/issues/130).

### Fixed

- **`lumira` skill now accepts `apiLatency`, `addedDirs`, and `worktreeBreadcrumb` as valid `display.*` keys** — previously the skill's valid-key guard rejected all three and would have told users their config was invalid. `apiLatency` has been live since v1.4.0 (latent bug); `addedDirs` and `worktreeBreadcrumb` are new in this release.

### Changed

- **Burn-rate math consolidated internally** — pace/quota burn-rate calculations are now computed once in a shared helper rather than duplicated across pace-delta and quota-projection modules. No behavior change for users. (#131)

## [1.6.1] - 2026-05-28

### Changed

- **Smaller npm package** — source maps (`*.map`) and type declarations (`*.d.ts`) are now excluded from the published tarball via the `files` allowlist. They are build artifacts that `npx lumira` never loads. Unpacked install size drops ~50% (≈633 KB → ≈321 KB); the tarball shrinks from ~167 KB to ~99 KB.
- **Bundle size guard now measures shipped JS only** — the CI/release guard previously summed all of `dist/` (including maps and declarations); it now counts just the `.js` files that actually ship and execute, so the ceiling reflects what users download. Ceiling adjusted to 400 KB accordingly (≈285 KB of JS today).

## [1.6.0] - 2026-05-24

### Added

- **Custom Commands widget** — user-defined shell commands rendered as statusline segments on any line (1–4). Configured via `customCommands` in `~/.config/lumira/config.json`. Commands are argv arrays (no shell expansion). TTL file-cache with background refresh — zero latency on the hot path. `onError`/`onTimeout` strategies (`hide`, `placeholder`, `output`, `stale`). Disabled by default; opt-in via `lumira custom enable`.
- **`lumira custom` CLI** — `enable`, `disable`, `list`, `test <id>`, and `logs` subcommands for managing custom commands without editing config by hand. Closes [#143](https://github.com/cativo23/lumira/issues/143).

## [1.5.0] - 2026-05-23

### Added

- **`lumira stats` CLI** — new subcommand that parses a Claude Code or Qwen Code session transcript `.jsonl` and prints an analytics summary: session duration, total cost, total tokens, cache hit rate, tool call frequency (`Bash×45 Read×32 ...`), and burn rate (`$/h`). **Auto-discovery is the default**: with no flags, derives the Claude Code project slug from `cwd` (`/foo/bar` → `-foo-bar`) and reads the newest `.jsonl` under `~/.claude/projects/<slug>/`; falls back to the globally most-recently-modified transcript when the cwd has no matching project dir, with a stderr notice so stdout stays parseable. Flags: `--session-id <path-or-uuid>` (override — path used as-is, bare uuid resolved under cwd-slug then globally), `--no-color` (also honors the `NO_COLOR` env var per no-color.org), `--json` (pretty-printed `SessionStats` for `jq` / CI). Qwen Code sessions are supported — cost and burn-rate lines are suppressed when the payload lacks usage blocks (`hasCostData: false`) so users never see a misleading `$0.00`. Closes [#114](https://github.com/cativo23/lumira/issues/114).

## [1.4.1] - 2026-05-23

### Added

- **Auto-compact proximity warning glyph (⚠)** — `contextBar` now emits a red ⚠ icon when context fill is in the 5pp window before the platform's auto-compact threshold (75–80% on Claude Code, 65–70% on Qwen Code by default). The glyph is independent of the user-configurable warning/critical thresholds — it tracks the platform constraint, not user preference. Qwen Code users who customized `model.chatCompression.contextPercentageThreshold` should mirror that value in lumira's `contextCriticalThreshold` for accurate gating. The install wizard preview now surfaces an educational footer explaining the behavior. Resolves [#138](https://github.com/cativo23/lumira/issues/138).

### Changed

- `contextBar` and `contextTokens` now compute context usage from `current_usage` primitives (`input + output + cache_read + cache_creation`) instead of relying on the hook-provided `used_percentage`. In most sessions the two values are within ~1pp — `cache_read_input_tokens` already absorbs outputs cached from prior turns, so the hook's figure is not meaningfully wrong. The new formula captures the current turn's output tokens before they enter the cache, which is useful for long-output turns (large code generation, refactors) where the difference can reach 2–5pp. Falls back to `used_percentage` for legacy payloads where `current_usage` is absent or not an object. Note: this does not change the ~80% auto-compact threshold — that is a Claude Code design constant (reserved headroom for output generation), not a measurement error. A follow-up will visualize that threshold on the bar. Partial mitigation for [#136](https://github.com/cativo23/lumira/issues/136).
- **contextBar default thresholds lowered to align with auto-compact reality** — `contextWarningThreshold` 70→65 (orange tier), `contextCriticalThreshold` 85→78 (red tier). The previous defaults marked the bar as "still safe" at 80%, but Claude Code auto-compact fires at ~80% of input tokens (reserves ~40K for output generation). New defaults give users actionable red color before auto-compact triggers. Users with custom thresholds in config are unaffected. Resolves part of [#138](https://github.com/cativo23/lumira/issues/138).

## [1.4.0] - 2026-05-19

### Added
- **API latency overhead widget** — line 2 now exposes the ratio of `cost.total_api_duration_ms` to `cost.total_duration_ms` as an integer percentage: `API 73%`. Distinguishes "the API is slow / network is the bottleneck" from "Claude is reasoning or running tools locally" — a signal no competing Claude Code statusline currently surfaces. Color escalates through severity tiers via a new SSOT `getApiLatencyTier` in `colors.ts`: dim (<40%, healthy) → default (40–69%, notable) → yellow (70–89%, warn) → orange (≥90%, critical, not blinkRed — this is a diagnostic signal, not an actionable emergency). Powerline mode escalates the segment background through the same tiers (`dirBg`/`taskBg`/`branchDirtyBg`) and sits at priority 65 between cost (70) and tokens (60). New `display.apiLatency` toggle is on by default in `full` and `balanced` — users who don't want the widget set `"display": { "apiLatency": false }` in their config. The `minimal` preset does not surface the widget (`renderMinimal` is opinionated). Defensive against malformed payloads with `Number.isFinite` guards on both timing fields. Closes #128.

## [1.3.1] - 2026-05-19

### Fixed
- **7d projection warning now surfaces below 50% used** — the warning shipped in v1.3.0 was wired inside the rate-limits loop and inherited the 50% badge-visibility filter, so it was silenced precisely in the window where it is most actionable. At 20% used on day 1 of a 7-day window, linear extrapolation predicts hitting 100% on day 5 — the math fired, the format produced `⚠ ~4d`, but the renderer dropped it. Now computed once upfront and surfaced two ways: attached to the badge when visible (≥50%, behaviour unchanged), or as a standalone segment when not. (PR #132)
- **Attached projection now carries severity color** — at ≥50% used, the warning concatenated to the 7d badge rendered uncolored because it sat outside the badge's color wrap. Crossing 49%→50% silently demoted the warning's visual urgency at the exact moment the badge appeared. Both classic (yellow/red ANSI wrap) and powerline (inline color escape) now apply the severity tier color to the attached projection. (PR #132)
- **Powerline standalone 🔥 outranks 5h critical at narrow cols** — standalone critical projection priority bumped from 80 to 86 so it survives narrow-terminal eviction when a 5h critical (priority 85) is also present. The 5h critical has a redundant time-to-exhaust carrier via pace delta; the standalone 🔥 has no other surface. (PR #132)

### Changed
- **Standalone projection warning is now independent of `display.rateLimits`** — matches the existing `paceDelta` precedent. Users with `display.rateLimits: false` may now see a projection warning that was previously suppressed. The projection is a discrete alarm signal, not part of the rate-limit family display. (PR #132)

## [1.3.0] - 2026-05-14

### Added
- **7d quota projection warning** — the 7d rate-limit segment now extrapolates the current burn rate and appends a warning when the quota would be hit before the window resets: `⚠ ~24h`, `⚠ ~2d`, `⚠ Tue`, or `🔥 ~8h` (critical icon under 12h). Renders in both classic and powerline modes; coexists with the existing reset countdown (e.g. `75%(7d) 144h00m 🔥 ~8h`). Default-on; off in the `minimal` preset. Gated by `display.quotaProjection`. Different from pace delta: pace looks at the 5h window's actual vs proportional burn; projection looks at the 7d window's exhaustion ETA. New module `src/render/quota-projection.ts` exposes `computeQuotaProjection` and `formatProjectionWarning` as a window-agnostic helper with an injectable `minElapsedSec` floor — the 7d caller pins it to 3600 (1h) so early-session bursts don't trigger projections the steady-state rate won't sustain. Weekday names use `'en-US'` locale to keep snapshots reproducible. Closes #118.

## [1.2.3] - 2026-05-13

### Fixed
- **Powerline cache hit rate now escalates color with severity** — the cache segment rendered with `palette.versionBg` regardless of urgency, so a degraded 39% reading looked identical to a still-healthy 85% one. Classic mode already escalated via `getCacheHitColor` on the foreground; powerline now does the same on the background: `mild` keeps `versionBg` (the segment already sits inside the <90% alarm-mode gate), `moderate` (40–69%) escalates to `taskBg`, `critical` (<40%) to `branchDirtyBg`. Mirrors the rate-limit escalation pattern at `powerline-line2.ts:73-77`. (#124, closes #120)

### Changed
- **Cache hit threshold logic lifted into a shared SSOT** — extracted `getCacheHitTier()` in `colors.ts` returning `'mild' | 'moderate' | 'critical'`. Both `getCacheHitColor` (classic fg) and the new powerline bg mapper consume it, eliminating the duplicated 70/40 boundaries that produced #120 in the first place. TypeScript exhaustiveness on both switches catches future tier extensions at compile time.

## [1.2.2] - 2026-05-08

### Fixed
- **Powerline-line1 widget parity gap** — `display.linesChanged`, `.worktree`, `.agent`, `.sessionName`, and `.style` were all honored by classic line1 but silently dropped by the powerline render. Users with these toggles enabled in `~/.config/lumira/config.json` got no rendering in powerline mode. Added the 5 segments with priorities 18–24 (drop after `tokenSpeed` when narrow; `style` drops first), palette assignments matching their semantic category (`linesChanged` and `sessionName` on `branchCleanBg`, `worktree` on `dirBg`, `agent` on `taskBg`). `linesChanged` renders as a single `+N -M` segment in powerline (vs classic's two-color spans, which the segment model can't express).

## [1.2.1] - 2026-05-07

### Fixed
- **Zombie subagents from oversized last lines** — long Opus reviewer subagents emitted closing assistant messages around 17 KB, which exceeded the 16 KB tail-chunk window the boundary reader used on large files. The last line failed to parse, `stop_reason` was unreachable, and the agent stuck on `running` indefinitely. Bumped `BOUNDARY_CHUNK_SIZE` to 64 KB and `LARGE_FILE_THRESHOLD` to 256 KB; peak buffer for a 10-agent miss is now ~1.3 MB.
- **Zombie subagents from `stop_reason: null` finalisations** — Claude Code occasionally writes the closing assistant message with `stop_reason: null` (text-only content, no `tool_use`) for short subagents that completed normally. Added a tell-apart heuristic: if the last assistant content carries no `tool_use` block, the agent is treated as completed regardless of `stop_reason`. Running agents waiting on a tool always have a `tool_use` block in their last assistant message, so the inverse direction is preserved.

## [1.2.0] - 2026-05-07

### Added
- **Subagents-dir live state** — reads per-subagent transcripts from `<session>/subagents/agent-<id>.jsonl` (Claude Code ≥ 2.1.x layout) as the primary source of agent status, surfacing background subagents whose parent `tool_use` stays buffered in the main JSONL. Status is derived from explicit on-disk markers only: `stop_reason: "end_turn"` for normal completion, the `[Request interrupted by user…]` marker for user kills; everything else is treated as running (no mtime grace window — its false negatives on long-tool agents outweighed the zombies it would otherwise prevent). Falls back to main-JSONL parsing when the dir is absent.
- **Cubes-icon widget on line 1 surfaces named subagents** — when exactly one *named* subagent (i.e. not `general-purpose` / `unknown`) is running, line 1 shows `⬚ <type>` next to the version, mirroring how Claude Code's `agent.name` widget already renders for `--agent`-launched sessions. Multiple-named-running stays collapsed under the line 3 `⚡N agents` count to avoid arbitrary picks. Closes the workaround documented in anthropics/claude-code#14306.
- New shared `realpathSafe` and `LUMIRA_ALLOWED_ROOTS` exports in `utils/path.ts` so the path canonicalisation + allow-list check is consistent across the transcript and subagents parsers.

### Fixed
- **`Task` → `Agent` tool name accepted** — Claude Code 2.1.x renamed the subagent dispatch tool. The transcript parser now matches both names so the live agent count widget works on every installed version (#121).
- **Zombie agents no longer resurrect** — when Claude Code re-emits a `tool_use` after its matching `tool_result` (observed when a subagent dispatch fails with "Agent type not found" and is retried), the parser now treats the first completion as authoritative. Previously left the `⚡N agents` widget stuck on indefinitely.

### Changed
- Bundle-size ceiling raised from 384 KB → 440 KB to fit the new subagents parser (~+36 KB). `ci.yml` and `release.yml` bumped in lockstep.

## [1.1.2] - 2026-05-07

### Fixed
- **Release workflow bundle-size ceiling synced** — v1.1.1 tag failed to publish because the bundle-size ceiling was duplicated between `ci.yml` and `release.yml`, and the v1.1.0 → v1.1.1 PR only bumped the former. v1.1.2 reissues the same content as v1.1.1 with the release-workflow ceiling now matched. Skip v1.1.1.

### Changed
- **Cache hit rate widget switched to alarm mode** — only renders when `cacheHitRate < 90%`. Anthropic's prompt cache pins this near 99% in healthy steady-state sessions, so an always-on 99% reading was wallpaper, not signal. Now mirrors the hide-when-healthy pattern used by rate-limits (≥50%) and agent-count (≥1). Color tiers updated to reflect "degrees of degradation": yellow 70–89%, orange 40–69%, blinkRed <40%.

## [1.1.0] - 2026-05-07

### Added
- **`display.paceDelta` toggle** — pace delta now has its own visibility flag, independent of `display.rateLimits`. Default true; off in the `minimal` preset. Lets users show the pace signal without the raw 5h/7d percentages, or vice versa.
  - **Migration note for users who set `display.rateLimits: false`**: in v1.0.x, that toggle also implicitly hid the pace segment. With independent gating, pace will now reappear unless you also set `"paceDelta": false` in your config.

### Fixed
- **Powerline countdown intentionally absent — now documented** — added a code comment explaining that the pace delta segment communicates time-to-exhaustion in powerline mode, replacing the classic-mode countdown signal.
- **`memory.ts` accepts an injectable `MemoryReader`** — the previous `getMemoryInfo()` test passed vacuously on CI runners without `/proc/meminfo` or `vm_stat`. Refactored to accept a `MemoryReader` (default uses `node:os` + `execFileSync` as before). 11 new deterministic tests cover both the linux freemem path and the darwin vm_stat parser. Production callers unchanged. **Behavior change:** the darwin path now returns `null` when `totalmem()` reports `0` (previously surfaced a phantom 100% reading).

## [1.0.1] - 2026-05-07

### Fixed
- **`normalize.ts` allows `cacheHitRate = 0` as a legitimate value** — the gate `cached > 0` collapsed "no cache hits this turn" into the same `undefined` as "no data at all". Now returns `0` when the per-turn denominator is positive, treating zero as data rather than absence-of-data.
- **Uninstall cleans up empty `skills/` parent dir** — after removing `skills/lumira/`, lumira now also attempts to remove the parent `skills/` directory. `rmdirSync` fails with `ENOTEMPTY` when other skills exist, so co-installed skills are preserved.

## [1.0.0] - 2026-05-07

First stable release. API is now considered stable under SemVer.

### Added — Session Intelligence
- **Pace delta widget** — shows `usedPct − elapsedPct` of the 5h rate-limit window. Turtle (🐢) when behind pace (healthy), car (🏎️) with time-to-exhaustion when ahead. Color escalates green → yellow → orange → blinkRed at 0/15/30/30+ deltas. Renders in both classic and powerline modes; gated by `display.rateLimits`.
- **Live agent count** — `⚡N agent(s)` segment showing the count of running subagents from the transcript. New `display.agents` toggle (default on; off in `minimal` preset). Renders in both classic and powerline modes.
- **Cache hit rate display** — appended to the token segment as `87%⚡` with green/yellow/orange tiers at 70/40 thresholds. Already gated by `display.cacheMetrics`.

### Fixed — Pre-v1.0 review pass
- **`installer.ts` atomic `settings.json` write** — `writeFileSync(tmp)` + `renameSync(tmp, dest)` mirrors the pattern in `saveConfig`, eliminating the corrupt-on-interruption window for `~/.claude/settings.json`.
- **`normalize.ts` defensive `context_window` guard** — null/undefined `context_window` no longer crashes `normalize()`; degrades gracefully via `(input.context_window ?? {})`.
- **`stdin.ts` 1 MiB limit + shape validation** — rejects runaway producers and non-object JSON (`null`, scalars, arrays). New `StdinParseError` subclass lets `index.ts` distinguish parse failures from real errors.
- **`shared.ts` `buildContextBar` clamping** — `pct > 100` or `pct < 0` no longer crashes via negative `repeat()` count; `Math.max(0, Math.min(segments, …))` bounds the fill.
- **`installer.ts` JSON shape validation** — only accepts plain objects (matches `config.ts:209`).
- **`installer.ts` ANSI sanitization** — foreign `statusLine.command` is now sanitized via `sanitizeTermString` before rendering in the warning banner.
- **`tui/select.ts` SIGINT/SIGTERM/SIGHUP handlers** — terminal raw mode and cursor are now restored on signal-induced exit.
- **`format.ts` NaN/Infinity guards** — `formatTokens`, `formatDuration`, `formatCost`, `formatBurnRate` now return empty/null for non-finite or negative inputs.
- **`transcript.ts` TodoWrite content rebuild** — content edits without status changes are now preserved instead of silently dropped.
- **Boundary tests pinned** — `getQuotaColor`, `getPaceColor`, `getCacheHitColor` boundary transitions are now explicitly tested.
- **Vacuous tests fixed** — `token-speed.test.ts` no longer conditional-asserts; `render/index.test.ts` and `integration.test.ts` now assert content rather than `length > 0`.

### Changed
- **`stdin.ts` returns `Promise<RawInput>`** — Qwen runtime branch is now reachable (was effectively dead code under `Promise<ClaudeCodeInput>`).
- **`index.ts` non-zero exit code on render failures** — Cron/CI invocations can now detect crashes (was silently exit 0 except for `SyntaxError`).

## [0.9.5] - 2026-05-06

### Fixed
- **`installer.ts` tmp file includes PID + timestamp** — `.<pid>.<ts>.lumira.tmp` eliminates collision risk between concurrent installs and makes stale tmp files from crashed processes unambiguous to clean up.
- **`uninstall()` error message split** — parse failures now emit "Could not parse settings.json" and return early; write failures propagate as thrown errors. Previously both failure modes showed the parse message regardless of the actual cause.
- **`powerline-line2` mirrors `display.health` hints** — config-health hints (`getConfigHealth`) were present in classic line2 but missing from the powerline render path. Added as priority-10 segments (lowest, evicted first on narrow terminals).

## [0.9.4] - 2026-05-06

### Fixed
- **`installer.ts` temp file in same directory** — temp file is now written to `<settingsDir>/.lumira.tmp` instead of a system temp path, eliminating the `EXDEV` cross-filesystem rename error on Linux when `~/.claude/` is on a different mount than `/tmp`.
- **`cache.ts` full MD5 digest** — cache key now uses the full 32-character hex digest instead of an 8-character slice, eliminating the 32-bit birthday collision risk for users with many concurrent worktrees.
- **`parsers/gsd.ts` balanced-quote stripping** — frontmatter values are now stripped with `/^(["'])(.*)\1$/` instead of independent leading/trailing replacements, preventing false-strip of values like `"it's"` or `'say "hi"'`.
- **`parsers/mcp.ts` `mcpServers` shape guard** — non-object or array `mcpServers` values no longer crash the parser; they now return `null`.
- **`stdin.ts` tagged `StdinParseError`** — parse errors are now a `StdinParseError` subclass of `SyntaxError`, letting `index.ts` narrow the catch and suppress the stderr dump only for expected parse failures.
- **`utils/terminal.ts` PPID parsing** — `comm` field is now sliced from after the last `)` in `/proc/<pid>/stat`, correctly handling process names that contain spaces or parentheses.
- **`utils/cache.ts` `getUid()` helper** — Windows fallback now uses `userInfo().username` in a try/catch to handle containers where the UID has no `/etc/passwd` entry, instead of crashing.
- **`render/powerline-line2.ts` parity with classic line2** — added 6 missing segment families: tokens (`↑`/`↓`), cache hit rate, burn rate (appended to cost), MCP server count/errors, Qwen metrics, and vim mode / effort level. All are gated by the same `display.*` flags as their classic counterparts.
- **`render/powerline-line3.ts` pending task count** — added `○ N` pending segment (priority 80 when running is present); completed tasks segment now always renders when present regardless of running state.
- **`render/text.ts` stray ANSI reset removed** — last-resort truncation in `fitSegments` no longer appends a bare `\x1b[0m]` that bled color into adjacent terminal output.
- **`tui/select.ts` `activeFinish` resolver** — module-level resolver is now set/cleared on each `selectItem` call and invoked on SIGINT/SIGTERM, ensuring the Promise always settles on signal-induced exit and raw mode is reliably restored.

### Tests
- Added 623-test suite covering all fixes above with TDD-first approach.

## [0.9.3] - 2026-05-07

### Fixed
- **Context tokens (`94k/200k`) now always appear before rate-limit segments on line 2** — critical rate limits (≥85%) were spliced right after the context bar, pushing the token count after the usage indicator. Context info (bar + tokens) is now always grouped before usage signals.

### Refactored
- **Dropped legacy top-level `cache_read_input_tokens` fallback** — pre-2.1.x Claude Code payloads that exposed `cache_read_input_tokens` at the top level of `context_window` (not nested under `current_usage`) now produce `undefined` for `tokens.cached`. `cacheHitRate` was already `undefined` for these payloads (no per-turn denominator), so both fields are now consistently `undefined` for legacy payloads. Closes #79, #80.

## [0.9.2] - 2026-05-06

### Fixed
- **`getQuotaColor` now guards non-finite inputs** — `NaN`, `Infinity`, and `-Infinity` all return `'blinkRed'` via an explicit `Number.isFinite` check. Previously `-Infinity < 50` evaluated to `true`, silently returning `'green'` for an invalid input.
- **`gsd` body Status checked independently of Phase line** — the `else if` that skipped the body `Status:` fallback when a `Phase: N of M` line was present is now a standalone `if`. Transcripts with a Phase line but no frontmatter `status` now correctly pick up the body value.
- **`powerline.ts` diamond width** — removed dead `+ 0` arithmetic in the diamond segment width calculation.
- **`text.ts` last-resort truncation adds ANSI reset** — `fitSegments` now appends `\x1b[0m]` after a hard-truncated segment to prevent color bleed into adjacent output.
- **`normalize.ts` cast removal** — `(input as { cwd?: string }).cwd` replaced with `input.cwd`; `RawInput` already declares `cwd?: string` on both union members.
- **`ThinkingEffort` type synced with `VALID_EFFORT_LEVELS`** — `'xhigh'` added to the union in `types.ts` to match the set in `normalize.ts`.
- **`transcript.ts` effort regex** — added `xhigh` to the alternation and scoped the match to `JSON.stringify(entry)` instead of the raw JSONL line.
- **`config.ts` argv regex** — `[= ]?` changed to `=?` for `--preset` and `--icons` flags; `[= ]` changed to `=` for `--powerline-style`. Since argv is already shell-tokenized, the space form could never match.
- **`cache.ts` Windows uid fallback** — `process.getuid?.() ?? 'default'` replaced with a `getUid()` helper that uses `getuid()` on POSIX and falls back to `userInfo().username` (with try/catch for containers where the UID has no `/etc/passwd` entry) on Windows.
- **`monokai.ts` intentional duplicate colors documented** — `red === magenta` and `brightBlue === cyan` are expected in Monokai's palette; comments make this explicit.

### Tests
- **False-confidence assertions tightened** — theme test asserts Dracula-specific cyan escape `\x1b[38;2;139;233;253m`; integration workspace fallback asserts specific basename; powerline-line3 both-segments test asserts `'Edit'` and `'1/1'` independently.
- **`displayWidth()` replaces `.length`** in terminal width assertions across `line1`–`line2` tests — byte length is wrong for ANSI-wrapped strings.
- **`ClaudeCodeInput` explicit type** replaces `as any` cast in `line3` and `line4` test helpers — AGENTS.md forbids `as any`.
- **`getQuotaColor` boundary coverage** — exact 49/50 (green→yellow), 69/70 (yellow→orange), 84/85 (orange→blinkRed) transitions tested; `Infinity` and `-Infinity` cases added (the latter actually validates the guard, as old code returned `'green'` for `-Infinity`).
- **MCP parser uses injection seam** — `vi.mock('node:fs')` replaced with a `McpReader` interface + optional `reader` parameter; `makeReader` throws on unregistered paths, eliminating silent false-passes.

## [0.9.1] - 2026-05-06

### Fixed
- **Installer writes `settings.json` atomically** via tmp+rename — interrupted installs no longer leave the user's Claude settings file truncated or corrupt.
- **Installer validates `settings.json` shape** — payloads that are valid JSON but not an object (`null`, arrays, scalars) are now treated as a parse failure and reset to a fresh settings file instead of crashing with a TypeError.
- **Foreign `statusLine.command` sanitized before display** — ANSI escape sequences in a third-party tool's command string are stripped before being printed in the installer's replacement warning banner.
- **`stdin` rejects non-object JSON payloads** — `null`, arrays, and scalars are now rejected with a descriptive error rather than propagating silently as `ClaudeCodeInput`.
- **`stdin` caps input at 1 MiB** — unbounded accumulation from a misbehaving producer is now rejected early.
- **`normalize` guards absent `context_window`** — payloads missing the `context_window` field no longer crash with `Cannot read properties of undefined`; token counts and `usedPercentage` degrade to zero.
- **`buildContextBar` clamps fill count** — `pct > 100` or `pct < 0` no longer throws `RangeError: Invalid count value` from `String.prototype.repeat`; `NaN` pct is treated as 0.
- **Format helpers guard `NaN` and `Infinity`** — `formatTokens`, `formatDuration`, and `formatCost` now return `''` instead of rendering `"NaNs"`, `"InfinityM"`, or `"$NaN"` into the statusline. `formatCost` also rejects negative values; `formatBurnRate` guards both negative cost and non-finite values.
- **`tui/select` restores terminal on SIGINT/SIGTERM/SIGHUP** — raw mode and hidden cursor are now cleaned up on signal-induced exit, not just natural exit.
- **`TodoWrite` merge preserves content updates** — renaming a todo without changing its status no longer silently discards the new text.
- **`config-health` walk aligns with `gsd` parser** — both now stop at `homedir()` with a limit of 10 directories, preventing the health hint and the actual GSD parser from disagreeing.
- **`lumira themes preview` accepts mixed-case theme names** — `Dracula`, `Nord`, etc. now match the same as their lowercase equivalents.
- **npm provenance attestation enabled** — `npm publish --provenance` is now passed so the `id-token: write` OIDC permission is actually used for supply-chain integrity.
- **`prepublishOnly` runs `lint` and `themes:validate`** — a local `npm publish` (e.g. emergency hotfix) can no longer bypass the WCAG contrast guard or type-check that CI enforces.

### Changed
- **`cacheHitRate` requires modern `current_usage` fields (#79)** — the legacy fallback that computed the per-turn cache-hit denominator from cumulative `total_input_tokens` has been removed. Only payloads that provide `context_window.current_usage` with per-turn token fields produce a `cacheHitRate`; older payloads return `undefined` (no misleading percentage from session-accumulated totals).
- **`getCacheFields` helper deduplicates `current_usage` access (#80)** — `normalize` now reads `current_usage` through a single helper instead of two separate blocks, removing the duplication noted in the v0.9.0 review.

## [0.8.0] - 2026-05-06

### Added
- **Rate limits as battery glyph (#91, #92).** The bolt prefix on the 5h/7d rate-limit segment is replaced with a Nerd Font Material Design battery icon that visually fills as your quota usage climbs. Colour (yellow/orange/red via `getQuotaColor`) keeps signalling tier; the glyph now signals **level** independently (battery_50 through battery_90), with the `battery_alert` glyph reserved for the 100% ceiling. Per icon mode:
  - `nerd` — 11 Material Design glyphs across deciles, alert at 100%
  - `emoji` — 🔋 below 85%, 🪫 at/above
  - `none` — empty (icon-less mode contract preserved)
- **Critical-tier rate-limit promotion.** When `usedPercentage >= 85%` (alert tier), the rate-limit segment now anchors right after the context bar instead of at the end of line 2. This guarantees critical quota information survives `fitSegments` eviction at narrow terminal widths — exactly when you most need to see it.
- **Defensive guards on rate-limit gating.** Malformed payloads with `NaN`/`Infinity`/string `usedPercentage` now skip the segment instead of rendering `"NaN%(5h)"`.

### Fixed
- **`displayWidth` undercount for Nerd Font Supplementary PUA-A glyphs.** Material Design Nerd Font icons (U+F0000–U+FFFFF) were counted as 2 cells by the catch-all `>= 0x1F000` rule, but render as 1 cell on patched fonts — matching how the existing BMP-PUA Nerd glyphs are already counted. Fixes `fitSegments` over-reserving width and dropping right-side segments earlier than necessary on tight terminals.

### Changed
- **Battery glyph dispatch matches displayed `%` rounding.** `nerdBattery(99.7)` now returns `battery_alert` (matching the `"100%"` displayed by `.toFixed(0)`) instead of `battery_90`. Prevents the glyph and the number from disagreeing at fractional ceiling values.
- **Layout-cols safety factor relaxed from 0.7 to 0.9 when stdout is non-TTY.** The historical 30% conservative reduction was overly defensive for the primary Claude Code statusline use case, where the host renders at full terminal width. New 10% headroom still hedges against host chrome (separators, gutters) without aggressively starving segments. Result: more segments fit at typical terminal widths.

## [0.7.2] - 2026-05-05

### Added
- **Configurable context bar thresholds** — `display.contextWarningThreshold` (default `70`) and `display.contextCriticalThreshold` (default `85`) let users tune when the context bar transitions through yellow/orange/red. Set both lower if you prefer earlier warnings, or higher if your workflow tolerates fuller buffers.

### Changed
- **Default color transitions shifted from 50/65/80 to 50/70/85.** The bar now stays yellow up to 70% (was 65%) and orange up to 85% (was 80%) before flashing red. If you preferred the old behavior, set `display.contextWarningThreshold: 65` and `display.contextCriticalThreshold: 80` in your config.

### Fixed
- **`getContextColor` now respects custom warning thresholds below the 50% green floor.** Previously a hardcoded `pct < 50 → green` short-circuit ignored `contextWarningThreshold` when set below 50, so a user with `contextWarningThreshold: 30` would still see green at 40%. The function now only returns green when both `pct < warning` and `pct < 50`.

## [0.7.1] - 2026-05-04

### Fixed
- Model name display now uses the sanitized `input.model` value from the normalization layer instead of reading `input.raw.model` directly. Previously all three renderers (`line1`, `minimal`, `powerline-line1`) bypassed `sanitizeTermString()`, which could allow terminal control sequences from a malformed stdin payload to reach the statusline output.
- Removed the now-dead `getModelName()` helper from `src/render/shared.ts`; its logic was already duplicated and superseded by `normalize.ts`.

## [0.7.0] - 2026-05-01

### Added
- **Modular theme system** — `src/themes/<slug>.ts` per theme, registry assembly in `src/themes/index.ts` with `assertValidRegistry` enforcing kebab-case slugs and uniqueness at module load. Adding a new theme is now one new file plus a one-line registration.
- **WCAG AA contrast guard** — `scripts/validate-themes.mjs` runs in CI and fails the build if any powerline cell drops below 4.5:1 against `fg`. Catches contributor PRs that submit unreadable palettes.
- **Theme contribution flow** — `.github/PULL_REQUEST_TEMPLATE/theme.md` (opt-in via `?template=theme.md`), expanded "Adding a theme" walkthrough in `CONTRIBUTING.md`.
- **README hero shot** — tokyo-night classic mode rendered at 2x DPR (`assets/showcase/hero-5-2.png`), placed above the fold.
- **Asciinema embed** — interactive demo (https://asciinema.org/a/apvjkloigO9hrdVA) showing the context bar filling 5%→96% with active tools and GSD widget.
- **Display section screenshots** — Custom / Minimal / Powerline mode mockups replace the previous ASCII text blocks.
- **Themes gallery** — all 7 themes rendered side by side in both classic and powerline modes (`assets/showcase/themes-gallery-classic.png`, `themes-gallery-powerline.png`).
- **README polish** — quick-start fast-path above the badges, Why lumira section, Requirements section, Themes promoted to top-level `##` heading, inline roadmap in Contributing, Discussions CTA above the TOC, trimmed Features list (18 → 8 hero bullets + collapsible disclosure for the rest).
- **`LICENSE` file** (MIT 2025-2026) — `package.json` declared MIT but the file was missing.
- **`homepage` and `bugs` fields** in `package.json`.
- **Reproducible demo pipeline** — `scripts/capture-payloads.mjs` (statusline wrapper that snapshots stdin payload + the live transcript file), `scripts/build-asciinema.mjs` (`.cast` builder with `--sort-by-context`, `--dedupe-by-context`, `--max-frames`), `scripts/build-display-screenshots.mjs` + `scripts/capture-display.sh` + `scripts/build-themes-gallery.mjs` + `scripts/capture-themes-gallery.sh` (chrome headless render → imagemagick auto-trim).
- **Theme palette attribution** in Credits — links to upstream specs for Dracula, Nord, Tokyo Night, Catppuccin, Monokai, Gruvbox, Solarized.

### Changed
- **Nord's powerline `modelBg`** darkened from `rgb(94,127,150)` to `rgb(84,113,137)` to satisfy WCAG AA contrast (was 4.24:1, now 5.21:1).
- **CI workflow** now declares `permissions: { contents: read }` at the top level (defense-in-depth read-only token; `release.yml` is the only workflow that needs write).

### Fixed
- Wrapper script `capture-payloads.mjs` no longer drops empty stdin pings on the floor — it forwards to lumira unconditionally so the statusline never goes blank during Claude Code restarts.

## [0.6.2] - 2026-05-01

### Added
- **`lumira themes` subcommand** — browse and preview the 7 built-in themes from the CLI without touching config. `lumira themes` (or `themes list`) prints names + one-liner descriptions; `lumira themes preview <name>` renders a 3-line sample; `--powerline` and `--style=<arrow|flame|slant|round|diamond|compatible|plain|auto>` toggle the powerline visual; `--all` renders every theme in catalog order (great for screenshots and the upcoming Show & Tell post). `lumira themes help` documents the surface.

### Changed
- **`POWERLINE_STYLE_NAMES` is now the single source of truth** for the valid powerline style set. `src/config.ts` (JSON validation + `--powerline-style` CLI parser) and `src/render/powerline.ts` (`PowerlineStyleName` type) both derive from it. A new test (`tests/render/powerline.test.ts`) asserts `POWERLINE_STYLES` map keys stay in sync — adding a name to one but not the other now fails CI.

### Fixed
- **Themes subcommand prototype-pollution guard** — `THEMES['__proto__']` and similar inherited members no longer bypass the unknown-theme check. `Object.prototype.hasOwnProperty.call` is used consistently in `runThemesCommand` and `resolveTheme`.
- **Themes subcommand error path now writes to stderr** with a non-zero exit code, so `2>/dev/null` and `echo $?` work as users expect.
- **Control-character sanitization on error banners** — invalid theme names no longer emit raw escape sequences into the user's terminal.

## [0.6.1] - 2026-04-30

### Fixed
- **Install wizard now shows distinct previews per preset.** `full` and `balanced` rendered identically because `buildMockContext` only mirrored the preset's layout while leaving every display toggle at its default. The wizard now goes through the same `applyPreset` code path as `loadConfig` / `mergeCliFlags`, so each preset shows the actual segment set users will see after install. CLI flags (`--full` / `--balanced` / `--minimal`) were never affected.

## [0.6.0] - 2026-04-30

### Added
- **Powerline renderer (line 1, 2, 3)** — opt-in via `style: "powerline"` (or `--powerline`). Seven separator presets: `arrow`, `flame`, `slant`, `round` (with caps + thin internal sep), `diamond` (per-segment pills), `compatible` (unicode `▶`, no Nerd Font needed), and `plain` (color blocks only). Pick with `powerline.style` in config or `--powerline-style=<name>` on CLI. `auto` picks `arrow` when Nerd Font is available, otherwise `compatible`. Hand-curated powerline palettes for all 7 built-in themes (dracula, nord, tokyo-night, catppuccin, monokai, gruvbox, solarized) — distinct hues per segment, all clear WCAG AA contrast for white fg. Themes without an explicit palette fall back to an auto-derived one. Includes **git-dirty bg swap** (branch segment turns red when staged/modified/untracked > 0) and **priority-based eviction** (drops lowest-priority segments first when the terminal is narrow). Named-ANSI terminals fall back to the classic renderer — powerline needs RGB backgrounds and named-ANSI has only 8 base hues.
- **OSC 8 hyperlinks** — the directory (line 1) is now a clickable `file://` link that opens the folder in the OS file manager, and the version tag links to the matching Claude Code npm release page. Modern terminals (iTerm2, WezTerm, Kitty, Alacritty, VS Code, tmux ≥3.4 with passthrough) render them as hyperlinks; terminals without support show plain text. Auto-disabled in Apple_Terminal (which leaks escape markers as text) and `TERM=dumb`. Opt out with `NO_HYPERLINKS=1`; force on with `FORCE_HYPERLINK=1`.
- **Config health widget** (opt-in, `display.health: true`) — line 2 surfaces silent fallbacks at a glance: `theme` set in named-ANSI mode (no effect), `style: "powerline"` in named-ANSI (falls back to classic), `gsd: true` with no `.planning/STATE.md` reachable from cwd. Hints sit on the right side next to vim/effort and are dropped silently if they would push line 2 past terminal width.
- **Context bar `plain` rendering mode** — when the bar is embedded in a powerline segment, cells inherit the segment background (proportion still reads from cell length) while the percentage value, warning icon (☠/🔥), and `/compact?` hint keep their alarm colors. Avoids the visible "holes" that inline `\x1b[0m` resets would leave inside a colored segment.

### Fixed
- **`stripAnsi` now handles the ST (`ESC \`) OSC terminator**, not just BEL. Required so OSC 8 sequences don't leak into `displayWidth()` and throw off terminal-width fitting.
- **Config health GSD walk uses `dirname`**, not `join(dir, '..')` — the prior form never resolved and silently bailed at the iteration cap on deeply-nested projects.

## [0.5.0] - 2026-04-23

### Added
- **`LUMIRA_DEBUG=1` env flag** for diagnostic logging. Writes to stderr so statusline stdout stays clean. Instruments transcript, GSD, and MCP parsers with decision traces (cache hits/misses, `.planning/STATE.md` resolution, which `.mcp.json` loaded which servers, malformed JSON). Useful when investigating "why doesn't X show up?" reports. Denylist accepts `0`/`false`/`no`/`off` (case-insensitive) for explicit disable.

### Security
- **`line1` renderer now reads from the normalized input layer** instead of raw stdin JSON. `input.worktreeName`, `input.agentName`, `input.sessionName`, and `input.outputStyle` have already passed through `sanitizeTermString()` (strips C0/C1/DEL control chars). Previously line1 was reading `input.raw.*` directly, bypassing that guard — same class of vulnerability as #14/#15, now closed.

## [0.4.0] - 2026-04-23

### Added
- **Two new themes: `gruvbox` and `solarized`** — both among the most-requested palettes. Catalog is now at 7 themes.
- **Actionable context hints** — `/compact?` (dim) at ≥80% context fill, `/compact!` (red) at ≥90%, nudging the user to reclaim context before the session stalls. Opt out via the new `showHint: false` option on `buildContextBar`. The `minimal` preset opts out automatically to preserve its tight single-line budget.

### Changed
- **Themes now work in 256-color terminals.** Previously `resolveTheme` returned null for any mode other than truecolor, silently disabling themes for users on VS Code terminal, tmux without `-2`, or SSH without `COLORTERM=truecolor`. Palettes now project each RGB value to the nearest xterm 256-color cube index (standard Chalk/ansi-styles algorithm). Named-ANSI mode still returns null by design — 8 base hues are not enough fidelity to honour a theme accurately.
- **GSD integration rewritten** to match the current `get-shit-done` state layout:
  - Update cache read from shared `~/.cache/gsd/gsd-update-check.json` (GSD #1421's tool-agnostic location), with legacy `~/.claude/cache/` fallback.
  - Current task is now derived from walking up from `cwd` looking for `.planning/STATE.md`, parsing the YAML frontmatter + `Phase: N of M (name)` line. Formatted as `milestone · status · phase (N/M)`.
  - `getGsdInfo` signature changed from `(session, claudeDir?)` to `(cwd, opts?)` with `claudeDir` and `sharedCacheFile` as test overrides.

## [0.3.2] - 2026-04-23

### Security
- Sanitize `ToolEntry.name`, tool targets (file paths / patterns / Bash commands), `TodoEntry.content`, and `AgentEntry` metadata at the transcript parser boundary so a malformed JSONL file cannot inject terminal control sequences via `line1`/`line3`.
- Sanitize `gsd.currentTask` from local todo JSON before it reaches `line4` and `minimal` renderers.

### Changed
- Collapse installer dual-path into a single linear flow; `configPath` defaults to `~/.config/lumira/config.json`. New `emitFooter()` helper emits skill install + Qwen notice + restart message from both success branches, eliminating drift risk.
- Replacement confirmation prompt now fires before the wizard, so a user declining to replace an existing statusline no longer wastes time configuring preset/theme/icons.
- Vitest pool explicitly pinned to `forks` with a comment explaining that `src/config.ts` and `src/tui/select.ts` carry process-scoped module flags.

### Fixed
- Remove unreachable `return leftStr` after the inner loop in `fitSegments`.

### Docs
- JSDoc and comments for test-only exports (`_resetMigrationFlags`, `buildMockContext`).
- Document `left[0]` assumption in the `fitSegments` last-resort branch.

### Tests
- Strengthen `fitSegments` drop-segment test with positive assertions that the model and branch segments survive.

## [0.3.1] - 2026-04-21

### Added
- Interactive install wizard (`npx lumira install`): choose preset, theme, and icons with arrow-key navigation and a live preview. Pre-selects current config values when re-running.
- ASCII banner printed on install with dynamic version from `package.json`.
- `/lumira` skill is now installed for Qwen Code as well (when `~/.qwen/` is detected).
- Render layer auto-switches to single-line output when the caller is Qwen Code, so Qwen users see the rich compact line regardless of their configured layout.

### Changed
- `saveConfig` writes `~/.config/lumira/config.json` atomically (tmp file + rename) with `0o600` permissions, preserving any keys the user set by hand.
- Branch name display caps raised across all terminal widths — long CA-ticket style branch names now show significantly more characters before truncating.
- `fitSegments` now drops tail left-side segments on overflow (symmetric with right-side behavior), preventing terminal line wrap when left segments collectively exceed the available width.

### Removed
- **BREAKING:** `qwen` preset removed. It was functionally identical to `minimal`; with the render-layer auto-switch, the alias no longer serves a purpose. Existing configs with `preset: "qwen"` are silently coerced to `minimal` and a one-shot stderr warning is printed. CLI flag `--qwen` is removed; use `--minimal` instead.

## [0.3.0] - 2026-04-15

### Added

- Full Qwen Code statusline compatibility — lumira now renders statuslines for both Claude Code and Qwen Code
- `normalize()` layer: single source of truth that unifies platform payloads into `NormalizedInput`
- `sanitizeTermString()`: strips C0, C1, and DEL control characters from all untrusted string fields before terminal output
- `--qwen` preset for compact single-line Qwen output
- `QwenInput` interface and `isQwenInput()` type guard with `api` sub-object discriminant
- `formatQwenMetrics()` shared helper for DRY rendering of Qwen API metrics
- `rateLimits` and `cacheHitRate` fields in `NormalizedInput`
- Qwen-native git branch, API metrics (requests/errors/latency), cached tokens, and reasoning thoughts display
- 26 sanitization and edge case tests — normalize.ts at 100% coverage
- AGENTS.md following official agents.md spec

### Changed

- Renderers consume `NormalizedInput` exclusively — zero `isQwenInput()` calls in the render layer
- `isQwenInput()` strengthened to check `api` sub-object, preventing false positives
- External git branch sanitized in `parseGitStatus()` with C0+C1+DEL regex
- `buildContextBar` simplified — removed dead `pctInsideBar` branch
- Model fallback changed from `'unknown'` to `''` (renderers skip empty model)

### Security

- All string fields from stdin JSON sanitized via `sanitizeTermString()` in normalize: model, sessionId, version, cwd, gitBranch, vimMode, sessionName, outputStyle, agentName, worktreeName
- Sanitization regex covers full C0 (`\x00-\x1f`), C1 (`\x80-\x9f`), and DEL (`\x7f`) ranges
- External git parser output sanitized before reaching terminal

## [0.2.2] - 2026-04-14

### Changed

- Upgrade dependencies: TypeScript 6.0.2, vitest 4.1.4, @types/node 25.x
- Add `types: ['node']` to tsconfig for @types/node@25 compatibility

## [0.2.1] - 2026-04-11

### Changed

- Normalize repository name to `lumira` across docs and config
- Wire install/uninstall subcommands into CLI entry point

## [0.2.0] - 2026-04-10

### Added

- `/lumira` skill for natural language configuration
- MCP server health display with parser and display toggle
- Named color themes: dracula, nord, tokyo-night, catppuccin, monokai
- Icon modes (nerd/emoji/none)
- Presets system with display toggle defaults
- Install/uninstall commands with backup support
- `contextTokens` display toggle and cache metrics display
- Cache metrics in line 2

### Changed

- Remove context bar brackets for cleaner display
- Rename layout values: `custom` → `full`, `multiline/singleline/auto`
- Unify all renderer signatures to `(ctx: RenderContext, c: Colors)`
- Make `loadConfig` injectable via Dependencies interface
- Extract shared render utilities into `src/render/shared.ts`

### Fixed

- Resolve npx symlinks with `realpathSync` for direct-run detection
- Tighten TTY regex to exclude underscore
- Replace module-level globals with per-path Map cache in transcript parser
- Validate backup JSON before restoring on uninstall
- Handle `resets_at` in seconds by converting to milliseconds
- Respect `display.tools` and `display.todos` in renderLine3
- Count M in col 0 as staged, not excluded
- Write cache to per-user subdirectory to prevent TOCTOU attacks
- Validate `/proc` symlink target before shell interpolation
- Installer now copies `/lumira` skill to `~/.claude/skills/`

## [0.1.0] - 2026-04-09

### Added

- Unidirectional statusline pipeline: stdin → parsers → RenderContext → render → stdout
- 3-line custom mode with progressive truncation for narrow terminals
- 1-line minimal mode (auto-switches at <70 columns, or `--minimal` flag)
- **Line 1 (Identity):** model, git branch with staged/modified/untracked counts, directory, lines changed, active task, worktree, agent, session name, output style, version
- **Line 2 (Metrics):** 20-segment context bar with color thresholds (green/yellow/orange/blinking red), token counts (input/output), cost with burn rate ($/h), session duration, token speed (tok/s), rate limit usage (5h/7d) with countdown, vim mode, thinking effort level
- **Line 3 (Activity):** active and completed tools with count badges, todo progress bar with status counts (conditional)
- **Line 4 (GSD):** current GSD task and update notification (conditional, `--gsd` flag)
- Git status parser with 5-second TTL file cache
- Transcript parser (JSONL) with mtime+size caching — extracts tools, agents, todos, thinking effort
- Token speed calculation with 2-second sliding window
- Memory usage detection (Linux `os.freemem`, macOS `vm_stat`)
- GSD integration — current task from todos, update availability check
- 3-tier color system: named ANSI (default), 256-color, truecolor — named by default to respect terminal themes
- Nerd Font icons: fa-robot, dev-git-branch, fa-folder-open, fa-fire, fa-skull, fa-comment, fa-clock, fa-bolt, fa-tree, fa-cubes, fa-hammer, fa-warning
- Config file support (`~/.config/lumira/config.json`) with 22 display toggles
- CLI flags: `--minimal` (force minimal mode), `--gsd` (enable GSD features)
- Dependency injection for full testability
- Unicode-aware display width calculation (CJK, emoji, combining marks, zero-width joiners)
- Progressive field truncation adapting to terminal width
- Stdin parser with progressive timeout (250ms first-byte, 30ms idle)
- Terminal width detection: TTY columns → COLUMNS env → /proc tree walk → tput fallback → 120 default
- Secure file cache with exclusive write flag (`wx`) and 0o600 permissions
- Path validation on transcript parser (only `~/.claude` or `/tmp`)
- Session ID sanitization in GSD parser (whitelist `\w` and `-`)
- Safe `execFile` wrapper (no shell injection) with configurable timeouts
- npm publishable with `"files": ["dist"]` and `prepublishOnly` script
- 138 tests across 21 test files with Vitest
- TypeScript strict mode, ES2022 target, NodeNext ESM
- Zero runtime dependencies

### Security

- Cache writes use `wx` flag (O_EXCL) to prevent symlink attacks
- Transcript path validation restricts reads to `~/.claude` and `/tmp`
- GSD session IDs sanitized against path traversal
- `execFile` used instead of `exec` to prevent shell injection (except terminal width detection where shell redirect is required with procfs-sourced paths)

[Unreleased]: https://github.com/cativo23/lumira/compare/v1.25.0...HEAD
[1.25.0]: https://github.com/cativo23/lumira/compare/v1.24.0...v1.25.0
[1.24.0]: https://github.com/cativo23/lumira/compare/v1.23.0...v1.24.0
[1.23.0]: https://github.com/cativo23/lumira/compare/v1.22.1...v1.23.0
[1.22.1]: https://github.com/cativo23/lumira/compare/v1.22.0...v1.22.1
[1.22.0]: https://github.com/cativo23/lumira/compare/v1.21.0...v1.22.0
[1.21.0]: https://github.com/cativo23/lumira/compare/v1.20.1...v1.21.0
[1.20.1]: https://github.com/cativo23/lumira/compare/v1.20.0...v1.20.1
[1.20.0]: https://github.com/cativo23/lumira/compare/v1.19.0...v1.20.0
[1.19.0]: https://github.com/cativo23/lumira/compare/v1.18.1...v1.19.0
[1.18.1]: https://github.com/cativo23/lumira/compare/v1.18.0...v1.18.1
[1.18.0]: https://github.com/cativo23/lumira/compare/v1.17.1...v1.18.0
[1.17.1]: https://github.com/cativo23/lumira/compare/v1.17.0...v1.17.1
[1.17.0]: https://github.com/cativo23/lumira/compare/v1.16.2...v1.17.0
[1.16.2]: https://github.com/cativo23/lumira/compare/v1.16.1...v1.16.2
[1.16.1]: https://github.com/cativo23/lumira/compare/v1.16.0...v1.16.1
[1.16.0]: https://github.com/cativo23/lumira/compare/v1.15.1...v1.16.0
[1.15.1]: https://github.com/cativo23/lumira/compare/v1.15.0...v1.15.1
[1.15.0]: https://github.com/cativo23/lumira/compare/v1.14.0...v1.15.0
[1.6.0]: https://github.com/cativo23/lumira/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/cativo23/lumira/compare/v1.4.1...v1.5.0
[1.4.1]: https://github.com/cativo23/lumira/compare/v1.4.0...v1.4.1
[1.4.0]: https://github.com/cativo23/lumira/compare/v1.3.1...v1.4.0
[1.3.1]: https://github.com/cativo23/lumira/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/cativo23/lumira/compare/v1.2.3...v1.3.0
[1.2.3]: https://github.com/cativo23/lumira/compare/v1.2.2...v1.2.3
[1.2.2]: https://github.com/cativo23/lumira/compare/v1.2.1...v1.2.2
[1.2.1]: https://github.com/cativo23/lumira/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/cativo23/lumira/compare/v1.1.2...v1.2.0
[1.1.2]: https://github.com/cativo23/lumira/compare/v1.1.0...v1.1.2
[1.1.0]: https://github.com/cativo23/lumira/compare/v1.0.1...v1.1.0
[1.0.1]: https://github.com/cativo23/lumira/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/cativo23/lumira/compare/v0.9.5...v1.0.0
[0.9.5]: https://github.com/cativo23/lumira/compare/v0.9.4...v0.9.5
[0.9.4]: https://github.com/cativo23/lumira/compare/v0.9.3...v0.9.4
[0.9.3]: https://github.com/cativo23/lumira/compare/v0.9.2...v0.9.3
[0.9.2]: https://github.com/cativo23/lumira/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/cativo23/lumira/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/cativo23/lumira/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/cativo23/lumira/compare/v0.7.2...v0.8.0
[0.7.2]: https://github.com/cativo23/lumira/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/cativo23/lumira/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/cativo23/lumira/compare/v0.6.2...v0.7.0
[0.6.2]: https://github.com/cativo23/lumira/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/cativo23/lumira/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/cativo23/lumira/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/cativo23/lumira/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/cativo23/lumira/compare/v0.3.2...v0.4.0
[0.3.2]: https://github.com/cativo23/lumira/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/cativo23/lumira/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/cativo23/lumira/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/cativo23/lumira/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/cativo23/lumira/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/cativo23/lumira/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/cativo23/lumira/releases/tag/v0.1.0
