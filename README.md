# lumira

Real-time statusline plugin for [Claude Code](https://code.claude.com) and Qwen Code.

<p align="center">
  <img src="assets/showcase/hero-5-2.png" alt="lumira statusline — tokyo-night theme" />
</p>

![lumira statusline demo — context bar filling, tools active, GSD widget](assets/showcase/demo.gif)

<sub>[Interactive version →](https://asciinema.org/a/apvjkloigO9hrdVA) (scrub, copy text, adjustable speed)</sub>

## Quick start

**Via Claude Code plugin (recommended):**

```
/plugin marketplace add cativo23/lumira
/lumira:setup
```

No npm required. The `/lumira:setup` skill writes `statusLine.command` automatically. Restart Claude Code when done.

**Via npm:**

```bash
npx lumira install
```

Interactive wizard — preset, theme, icons — previewed live before write.

[![npm version](https://img.shields.io/npm/v/lumira?color=cb3837&logo=npm)](https://www.npmjs.com/package/lumira)
[![npm downloads](https://img.shields.io/npm/dw/lumira?color=cb3837&logo=npm&label=downloads%2Fweek)](https://www.npmjs.com/package/lumira)
[![License: MIT](https://img.shields.io/npm/l/lumira?color=blue)](LICENSE)
![Node](https://img.shields.io/node/v/lumira)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue)
![Dependencies](https://img.shields.io/badge/runtime%20deps-0-brightgreen)
[![CI](https://github.com/cativo23/lumira/actions/workflows/ci.yml/badge.svg)](https://github.com/cativo23/lumira/actions/workflows/ci.yml)
![Claude Code](https://img.shields.io/badge/Claude_Code-compatible-2d3748?logo=data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxMjggMTI4IiB3aWR0aD0iMTI4IiBoZWlnaHQ9IjEyOCI+PHBhdGggZD0iTTY0IDEyOEMzNS44IDEyOCAxMyAxMDUuMiAxMyA3N0MxMyA0OC44IDM1LjggMjYgNjQgMjZjMjguMiAwIDUxIDIyLjggNTEgNTFzLTIyLjggNTEtNTEgNTF6IiBmaWxsPSIjMjQyNTJGIi8+PC9zdmc+)
![Qwen Code](https://img.shields.io/badge/Qwen_Code-compatible-6156FF)

> **What's new in v1.25.0:** lumira now treats everything it reads from outside as untrusted. [Custom Widgets](#custom-widgets) can no longer smuggle terminal escapes past the filter (a widget's output, labels and `lumira widget` output are all stripped), a widget that fills its output cap shows what fit with a trailing `…` instead of vanishing, and `lumira widget test` now behaves like the real statusline. A hostile `.mcp.json` or `STATE.md` can't freeze it, the temp cache is only used when it is yours, token speed is kept per session, a CRLF `STATE.md` keeps its GSD line, and a runaway task list no longer turns off transcript resume. Powerline segments no longer show a background gap after coloured text. Recent highlights: lumira declares **Node 22 or later** (v1.24.0); the ⚠ [compact warning](#compact-warning) works again on Claude Code's 400K–1M windows, and long sessions no longer freeze the tools, todos and agents lines (v1.23.0, with a breaking change to `CLAUDE_CODE_AUTO_COMPACT_WINDOW`: it is now a token count); [`lumira-agentrow`](#subagent-rows) draws the agent panel on Claude Code 2.1.330+ (v1.22.0); a long session no longer costs a full transcript read on every refresh (v1.21.0); the [prompt cache badge](#prompt-cache-badge) warns before the cache goes cold (v1.19.0) — full [feature comparison](#how-lumira-compares) since v1.10. Still a **Claude Code plugin** — `/plugin marketplace add cativo23/lumira`, no npm required; run `/lumira:setup` to activate.

## Table of contents

- [Why lumira?](#why-lumira)
- [How lumira compares](#how-lumira-compares)
- [Requirements](#requirements)
- [Features](#features)
- [Install](#install)
- [Display modes](#display)
- [Themes](#themes)
- [Stats CLI](#stats-cli)
- [Subagent rows](#subagent-rows)
- [Prompt cache badge](#prompt-cache-badge)
- [Compact warning](#compact-warning)
- [Powerline](#powerline)
- [Configuration](#configuration)
- [Performance](#performance)
- [Custom Widgets](#custom-widgets)
- [Contributing](#contributing)
- [License](#license)

## Why lumira?

Claude Code's default statusline shows the model name and current directory. That's it. Lumira surfaces what actually changes during a session and what you'd want to react to:

- **Context-window pressure** — color-coded bar from green to blinking red, with a `/compact?` hint at high fill so you act before hitting the wall.
- **Burn rate** — `$/h` next to total cost, so a runaway agent shows up immediately.
- **Rate-limit battery** — 5h/7d usage shows as a Nerd Font battery glyph (or 🔋/🪫 in emoji mode) that fills as you consume quota, with a reset countdown above 70%. Hidden below 50% to keep the line uncluttered when you have margin.
- **Active tools, agents, and todo progress** — parsed from the live transcript, updated every render.
- **Cross-platform** — same config drives Claude Code and Qwen Code; Qwen sessions auto-collapse to single-line.

Inspired by [GSD's](https://github.com/open-gsd/gsd-core) statusline; takes its own stance on opt-in powerline rendering, theme contrast guarantees, and Qwen Code compatibility.

## How lumira compares

The Claude Code statusline space has several good tools. Here's an honest head-to-head on **features** against the other true statuslines (feature claims checked against each tool's current README, 2026-06-14):

| Tool | Runtime / deps | Distribution | Platforms | Config UX | Powerline + themes | Session-intel widgets |
|---|---|---|---|---|---|---|
| **lumira** | TS / **0 runtime deps** | npm + npx + plugin (+ Qwen skill) | **Claude Code + Qwen Code** | Wizard + JSON + CLI flags | Yes (7 styles) + 7 themes, **WCAG-AA guard** | **Quota projection, pace delta, API-latency, auto-compact glyph + counter, cache, agents, MCP, todos, tools** + `stats` CLI |
| ccstatusline | TS / bundled | npm + npx | Claude Code | **Ink TUI** (live preview) | Yes + themes | Context, cost, usage %, block timer, compaction count, git; no quota/pace/latency |
| claude-hud | JS / Node 18+ | Plugin marketplace | Claude Code (v1.0.80+) | Guided `/configure` + JSON | No / no themes | Context, 5h/7d usage, cost, git, tools, agents, todos, cache TTL; no quota ETA/pace/latency |
| CCometixLine | Rust binary | npm + binary + source | Claude Code | TUI (TOML) | Yes + themes | Model, dir, git, context %, usage, cost, time, output-style |
| claude-pace | Bash + jq | curl + plugin + npx | Claude Code 2.1.80+ | JSON block | No / no | 5h+7d %, pace delta, reset countdown, git diff; ~10ms (lightest) |
| cship | Rust binary | binary / script / cargo | Claude Code | TOML (Starship-style) | Yes (Starship) + themes | Cost, context bar, usage limits, model, effort, agent, session, peak-time |
| starship-claude | Shell / needs Starship | Plugin + manual | Claude Code (no tmux) | Wizard + TOML | Via Starship + palettes | Context bar, model, session |

**Where lumira leads:** breadth of session-intelligence widgets — sole owner of an API-latency widget, a 7-day quota *projection ETA*, an MCP-server count, and a bundled `stats` analytics CLI, on top of the full pace / agents / todos / cache set. Plus zero runtime deps, dual-platform (Claude Code **and** Qwen Code), and WCAG-AA contrast enforced in CI on every theme. **Where it doesn't:** no Ink-style interactive widget builder — config is a wizard + JSON, not a live drag-and-drop TUI.

See [`docs/competitive-comparison.md`](docs/competitive-comparison.md) for the full per-widget matrix, config-UX detail, and distribution breakdown across every tool.

## Requirements

- **Node ≥22**
- **Nerd Font** (recommended) — for branch, folder, model, and spinner icons. **Use a recent build (Nerd Fonts v3.0+);** some indicators use newer Material Design Icons codepoints (e.g. the extended-thinking glyph `U+F09D1`) that older font releases render as a blank/tofu cell. Falls back to plain glyphs via `icons: emoji` or `icons: none`.
- **Truecolor terminal** (for themes / powerline) — auto-detected via `COLORTERM=truecolor`. 256-color terminals get a nearest-index projection; named-ANSI terminals fall back to default colors silently.

## Features

- **Context bar with thresholds** — green → yellow → orange → blinking red, plus an actionable `/compact?` hint when fill is high.
- **Session intelligence** — pace delta (🐢/🏎️) shows whether you're burning quota faster than the time window allows, with ETA when ahead of pace. Live agent count and cache hit rate round it out.
- **Powerline mode** + 7 separator presets (`arrow`, `flame`, `slant`, `round`, `diamond`, `compatible`, `plain`) across 3 lines.
- **OSC 8 hyperlinks** — clickable directory, repo, PR, and version tag on iTerm2, WezTerm, Kitty, VS Code, Alacritty.
- **7 hand-curated themes** — `dracula`, `nord`, `tokyo-night`, `catppuccin`, `monokai`, `gruvbox`, `solarized`. WCAG AA contrast guaranteed in CI.
- **Token + cost metrics** — input/output counts, speed (tok/s), $ total + burn rate ($/h), cache hit rate.
- **Auto-fits at <70 cols** — switches from 3-line custom mode to single-line minimal automatically.
- **Zero runtime dependencies** — Node 22+ only.
- **Dual-platform** — Claude Code and Qwen Code share the same config.

<details>
<summary>Everything else lumira shows</summary>

- **Git status** — branch + staged/modified/untracked counts, 5s TTL cache. Branch turns red on dirty repos in powerline mode.
- **Repo identity** — when Claude Code exposes `workspace.repo`, line1 shows `owner/name` as a segment linked (OSC 8) to the repo on its host. Toggle via `display.repo`.
- **PR widget** — open pull request/merge request for the current branch, with review state colored by tier (`approved`/`pending`/`changes_requested`) and an OSC 8 hyperlink to it. Shows `#N` for GitHub PRs, `!N` for GitLab MRs (including self-hosted instances) — the prefix is derived from the URL's path shape, not the hostname. Toggle via `display.pr`.
- **Rate limits** — 5h/7d usage as a battery glyph (Nerd Font level fill, or 🔋/🪫 in emoji mode) with color tier and reset countdown. Threshold-gated at 50% to stay invisible while you have margin.
- **Pace delta** — `usedPct − elapsedPct` of the 5h window. Turtle when behind pace (healthy), car with time-to-exhaustion when ahead. Color escalates green → yellow → orange → blinkRed. Toggle independently via `display.paceDelta`.
- **7d quota projection** — when the current burn rate would exhaust the 7d quota before the window resets, the 7d segment grows a warning: `⚠ ~24h`, `⚠ ~2d`, `⚠ Tue`, or `🔥 ~8h` (critical icon under 12h). Default on. Toggle via `display.quotaProjection`; off in the `minimal` preset. Different from pace delta — pace looks backwards at the 5h window's actual vs proportional burn, projection looks forwards at the 7d window's exhaustion ETA.
- **Active agents** — live count of running subagents (`⚡N agents`) plus types parsed from the transcript. Toggle via `display.agents`.
- **Subagent panel rows** — custom rendering for each row in Claude Code's agent panel via [`lumira subagent`](#subagent-rows): a state glyph (running / done / error / killed), the agent type and model as aligned columns, what each agent is doing, and its token count, in your configured theme and icon set. Opt-in at install.
- **Cache hit rate** — prompt cache efficiency for the current turn (`87%⚡`). Alarm-mode: hidden while ≥90% (Anthropic's prompt cache pins this near 99% in healthy steady state, so an always-on number is wallpaper, not signal). Surfaces as yellow/orange/blinkRed only when the cache is actually degrading. Same hide-when-healthy pattern as rate-limits and agent count.
- **Prompt cache badge** — warns before your prompt cache goes cold (`❄ 8m · 103k`), once it has (`❄ cold · 103k`), and right after a cache miss (`miss ×2 · 203k · model changed`). Hidden while the cache is healthy. See [Prompt cache badge](#prompt-cache-badge) for how to read it. Toggle: `display.promptCache`.
- **GSD integration** — current task and update notifications (opt-in).
- **Config health widget** — surfaces silent fallbacks (theme/powerline degrading in named-ANSI, missing GSD STATE.md). Opt-in.
- **Memory usage** — process RSS percentage.
- **MCP server detection** — count of attached MCP servers per session.
- **Fast mode badge** — shown when CC reports Opus running at 2.5x output speed (premium pricing). Renders as `fast` next to the same lightning glyph used for cache hit rate (nerd: `U+F140B`, emoji: `⚡`). Toggle: `display.fastMode`.
- **Vim-mode hint, thinking effort, worktree, output style, session name, added-dirs badge, worktree origin-branch breadcrumb** — all togglable per-field via `display.*`.
- **3-tier color system** — named ANSI / 256-color / truecolor, auto-detected.
- **Config-driven** — every feature toggleable via JSON config + CLI flags.

</details>

## Install

### Option 1 — Claude Code plugin (recommended)

No npm required. Works with the Claude Code plugin marketplace:

```
/plugin marketplace add cativo23/lumira
/lumira:setup
```

`/lumira:setup` finds the cached binary, writes `statusLine.command` to `~/.claude/settings.json`, and creates a default config. Restart Claude Code when done. To customize afterward: `/lumira:lumira`.

### Option 2 — npm

```bash
npx lumira install
```

The installer walks you through **preset** (`full` / `balanced` / `minimal`), **theme**, and **icons** — showing a live preview at each step. Press `Esc` to abort without writing anything. In non-interactive shells (piped stdin, CI), the installer skips the wizard and writes sensible defaults (`preset: balanced`, `icons: nerd`). If Qwen Code is detected (`~/.qwen/` exists), the `/lumira` skill is installed for both CLIs.

For the fastest statusline (the command runs on **every** render), the installer offers to install lumira globally so it can invoke the compiled binary directly (`lumira`, ~60ms) instead of `npx` (~10× slower). It also migrates older `npx lumira@latest` setups to the faster form automatically.

Or install globally:

```bash
npm install -g lumira
lumira install
```

To uninstall:

```bash
npx lumira uninstall
```

Uninstall only touches `statusLine` and `subagentStatusLine`, and only while they still point at lumira: if lumira replaced another statusline, that one comes back; everything else in `settings.json` — including edits you made after installing — stays as it is. If the backup lumira made at install time is corrupt, it is kept for you to recover by hand.

Your preferences are saved to `~/.config/lumira/config.json` — hand-edited keys (e.g. custom `display` toggles) are preserved on re-install. If `settings.json` or `config.json` isn't valid JSON (a trailing comma, a comment), the installer stops and tells you which file to fix instead of overwriting it.

### Manual setup

The `statusLine.command` runs on every render, so prefer the **direct binary**. Install globally (`npm install -g lumira`), then add to `~/.claude/settings.json`:

```json
{
  "statusLine": {
    "type": "command",
    "command": "lumira",
    "padding": 0
  }
}
```

If installed from source, point at the compiled entry:

```json
{
  "statusLine": {
    "type": "command",
    "command": "node /path/to/lumira/dist/index.js",
    "padding": 0
  }
}
```

> Without a global install you can use `"command": "npx lumira"` — it works, but resolves through npx on every render (~10× slower). Avoid `npx lumira@latest`: the `@latest` hits the npm registry on every render.

**Keeping idle sessions fresh (`refreshInterval`)** — Claude Code only re-renders the status line on session events, so time-based data (the clock, quota projection) goes stale while a session sits idle. Add CC's `refreshInterval` (seconds, minimum `1`) to `statusLine` in `settings.json` to also re-run on a fixed timer:

```json
{
  "statusLine": {
    "type": "command",
    "command": "lumira",
    "padding": 0,
    "refreshInterval": 5
  }
}
```

Set `refreshInterval` in lumira's own `~/.config/lumira/config.json` instead (see [Configuration](#configuration)) and re-run `lumira install` to have it transcribed into `settings.json` for you. It only applies to the main `statusLine` — `subagentStatusLine` isn't affected, since the agent panel already updates on token-stream events. Values below `1` (CC's documented minimum) round up to `1`, and non-integers truncate — a value that low means one process spawn per second for the session's lifetime, so prefer `5`+ unless you specifically need second-level freshness. **One-way transcription:** removing the key from `config.json` and re-running `lumira install` does NOT remove an already-transcribed `refreshInterval` from `settings.json` — the installer only ever preserves or overwrites, never deletes it. Unset it by editing `settings.json` directly.

**Clickable footer badges (`footerLinksRegexes`)** — a separate, native Claude Code feature (no lumira script involved): configure `footerLinksRegexes` in `settings.json` to turn IDs that appear in the conversation (ticket numbers, PR links, etc.) into clickable badges in CC's footer row, below the status line. See the [Claude Code settings docs](https://code.claude.com/docs/en/settings#footer-link-badges).

## Display

### Custom Mode (default, >=70 columns)

![custom mode — 3 lines: model + git + dir + version, context bar + tokens + cost + time, tools + todos](assets/showcase/mode-custom.png)

### Minimal Mode (<70 columns or `--minimal`)

![minimal mode — single line: dir + branch + model + bar + tokens + cost](assets/showcase/mode-minimal.png)

### Powerline Mode (opt-in via `style: "powerline"`)

![powerline mode — same content with arrow separators and per-segment backgrounds](assets/showcase/mode-powerline.png)

Each segment renders with a distinct background color drawn from the active theme; segments are separated by a Nerd Font glyph (default ``). On dirty git repos the branch segment turns red. Falls back to classic mode silently in named-ANSI terminals (powerline needs RGB backgrounds). See [Powerline](#powerline) below for the 7 separator styles.

## Themes

Seven hand-curated themes, every one tested for WCAG AA contrast against white foreground in CI. Themes apply to both classic and powerline modes:

`dracula` · `nord` · `tokyo-night` · `catppuccin` · `monokai` · `gruvbox` · `solarized`

**Classic mode** — pipe-separated layout, theme colors applied to text:

![all 7 themes in classic mode](assets/showcase/themes-gallery-classic.png)

**Powerline mode** — colored segment backgrounds with arrow separators:

![all 7 themes in powerline mode](assets/showcase/themes-gallery-powerline.png)

Themes apply in truecolor and 256-color terminals; named-ANSI terminals fall back to default colors (8 base hues can't represent arbitrary palettes).

### Browse from the CLI

Try a theme without touching your config:

```bash
lumira themes                                # list all themes
lumira themes preview tokyo-night            # render a sample
lumira themes preview nord --powerline       # same in powerline (default arrow separator)
lumira themes preview gruvbox --style=flame  # powerline with flame separator
lumira themes preview --all                  # render every theme in sequence
lumira themes preview --all --powerline      # the powerline grid (great for screenshots)
```

### Want your favorite theme?

Adding a theme is a single new file plus a one-line registration. Every PR runs the **WCAG AA contrast guard** — if any powerline cell drops below 4.5:1 against the foreground, CI rejects it. See [CONTRIBUTING.md → Adding a theme](CONTRIBUTING.md#adding-a-theme) for the walkthrough.

## Stats CLI

`lumira stats` reads a Claude Code or Qwen Code transcript `.jsonl` and prints a one-shot analytics summary — session duration, total cost, token totals, cache hit rate, tool call frequency, and burn rate (`$/h`). Useful for post-session review, scripting, and CI dashboards.

```bash
# Just works — auto-discovers the newest transcript for the current cwd.
lumira stats
# Session: 2h 15m — $4.23 — 156k tokens — 87% cache
# Tools: Bash×45 Read×32 Write×18 Edit×12 Agent×8
# Burn: $1.88/h
```

**Auto-discovery:** with no flags, `lumira stats` derives the Claude Code project slug from `cwd` (`/home/me/proj` → `-home-me-proj`) and reads the newest `.jsonl` under `~/.claude/projects/<slug>/`. If the current directory has no matching project dir, it falls back to the globally most-recently-modified transcript under `~/.claude/projects/` and prints a notice to stderr ("reading most recent session from …") so JSON pipelines on stdout stay clean.

**Flags:**

- `--session-id <path-or-uuid>` — override auto-discovery. A path (anything containing `/` or ending in `.jsonl`) is used as-is. A bare uuid is resolved first under `~/.claude/projects/<cwd-slug>/<uuid>.jsonl`, then by scanning every project dir for that filename.
- `--no-color` — strip ANSI escapes (also honored when the `NO_COLOR` env var is set, per [no-color.org](https://no-color.org)).
- `--json` — emit the raw `SessionStats` object as pretty-printed JSON for `jq` / CI composability.

**Qwen Code sessions** are parsed the same way, but cost and burn-rate lines are suppressed when the transcript lacks usage blocks (`hasCostData: false` in the JSON output) — no misleading `$0.00`.

## Subagent rows

Claude Code 2.1.323 **removed** the `subagentStatusLine` setting, so on 2.1.323 and later the agent panel can only be customized by a *mod*. Lumira ships one, `lumira-agentrow`, for Claude Code 2.1.330 or later. On older versions keep using the `lumira subagent` command described [below](#claude-code-before-21323-lumira-subagent).

### The `lumira-agentrow` mod (Claude Code ≥ 2.1.330)

Install it from the lumira marketplace:

```bash
claude plugin install lumira-agentrow --marketplace cativo23/lumira
```

Each subagent row in the agent panel then carries what Claude Code's own row leaves out:

```
◔ general-purpose · haiku · high  Scan the repo  1m12s · $0.05 · 110k/1.0M 11% · running
✔ Explore · sonnet  Map the auth module  $0.12 · 48k/1.0M 5% · completed
```

Reading a row, left to right:

| Part | Example | Meaning |
|---|---|---|
| Glyph | `◔` `✔` `⚠` `–` `❚❚` `◌` | State: running (cyan), completed (green), failed (red), killed (`–`) or paused (`❚❚`) in yellow, pending (`◌`, dim). With `icons: "none"` the glyphs become `*` `+` `!` `-` `=` `.`; the trend bars and the `·` separators stay as they are |
| Agent · model · effort | `general-purpose · haiku · high` | Which kind of subagent, the model family it runs on, and the reasoning effort set for it. Effort is left out when the agent just takes the session's |
| Description | `Scan the repo` | What the agent was asked to do |
| Elapsed | `1m12s` | **Wall-clock time since it started, shown only while it runs.** A finished agent drops it, so a stale timer never looks like a live one |
| Cost | `$0.05` | What this agent's own requests have cost so far — an estimate priced the way `/cost` prices them, so it can differ slightly from your bill. It grows with the agent and does not include its parent's spending |
| Context | `110k/1.0M 11%` | Tokens the agent holds (its latest request's input plus all its output) against its model's context window. Green below 60 %, yellow from 60 %, red from 85 % — a red agent is close to compacting |
| Trend | `▁▃▆█` | Off by default. The agent's last readings, about five seconds apart, each bar relative to the highest one: a climbing staircase is a working agent, flat bars are a parked one |
| State | `running` | The state in words |

Anything Claude Code doesn't report for an agent (no model resolved yet, no cost recorded) is left out rather than shown as zero. Text from the agent is stripped of escape sequences, control characters, zero-width marks and bidirectional overrides before it is drawn, so a description can't move the cursor, forge a link or reorder the row.

**Turn pieces off** with a `subagentRow` block in `~/.config/lumira/config.json`. Every key is a boolean and optional; the mod rereads the file when it changes, within about five seconds, so there is nothing to restart:

```json
{
  "subagentRow": { "type": true, "effort": true, "elapsed": true, "cost": true, "context": true, "sparkline": false }
}
```

Those are the defaults. A value that isn't a boolean is ignored. The mod also follows the `icons` value in that file for its glyphs (a `--icons=` flag given to the statusline is not visible to it). It reads the file from `~/.config/lumira/` on Linux and macOS and from `%USERPROFILE%\.config\lumira\` on Windows, the same place `lumira` itself uses; if the file is missing or unreadable it falls back to the defaults.

### Claude Code before 2.1.323: `lumira subagent`

Claude Code (≥ 2.1.x) exposed a [`subagentStatusLine`](https://code.claude.com/docs/en/statusline#subagent-status-lines) hook that lets a command customize how each subagent renders in the agent panel — replacing the default `name · description · token count` row. `lumira subagent` reads the visible tasks from stdin and renders each row in your configured theme and icon set:

```
󱎫 Explore          haiku   reviewing auth module · 15k tok · running
✓ general-purpose  sonnet  exploring the codebase · 3k tok · done
```

Reading a row, left to right:

| Part | Example | Meaning |
|---|---|---|
| Glyph | `󱎫` / `✓` / `⚠` / `—` | State: running (cyan), done (green), error (red), killed — stopped by you, not a failure (yellow) |
| Agent type | `Explore`, `general-purpose`, `code-reviewer` | Which kind of subagent it is — built-in or one of your custom agents. Claude Code's own row shows this too; lumira keeps it so replacing the row doesn't lose it. Names longer than 28 columns are cut |
| Model | `haiku`, `sonnet`, `opus` | The model family the subagent runs on (dim). Claude Code's default row doesn't show it — handy when you mix models across agents |
| Description | `reviewing auth module` | What the agent was asked to do |
| Tokens · state | `15k tok · running` | Its running token count and state in words |

The type and model line up as columns across all visible rows, so parallel agents are easy to tell apart. Both need Claude Code ≥ 2.1.293: on older versions the columns are left out and rows look exactly as before, and a row that lacks one (say, a model Claude Code hasn't resolved yet) leaves that cell blank. Only `claude-…` model ids have a family to show. When rows don't fit, the descriptions are shortened first, then the model column is dropped, then the type column is narrowed — decided once for all rows so they stay aligned, and the state glyph and label always stay.

The **description** column falls back through `name → a meaningful type → description → id`: Claude Code reports every Task subagent with the generic `type: "local_agent"` and no `name`, so in practice it's the `description`. Rows respect your `icons` (`nerd`/`emoji`/`none`) and `colors.mode` config, and text from the payload is stripped of terminal control characters before it's drawn.

**Enable it:** on Claude Code before 2.1.323 the installer offers to register `subagentStatusLine` alongside the main statusline (opt-in — it never writes the second key without asking). The installer finds your version by running `claude --version`; from 2.1.323 it stops offering the key, because Claude Code ignores it. On 2.1.330 or later it also removes the `subagentStatusLine` entry lumira registered earlier (only the exact `<command> subagent` shape the installer writes; any other entry, even one that mentions lumira, is left alone) and prints the [mod's](#the-lumira-agentrow-mod-claude-code--21330) install line; between 2.1.323 and 2.1.329 it leaves your settings alone and says the mod needs 2.1.330. If `claude` isn't on your `PATH`, or can't be started directly (a Windows `.cmd` shim may not be), the version is unknown: nothing is changed and the install line is printed. The check runs from your home directory, so a `claude` sitting in the folder you ran it from is never picked up. To wire the command manually, add to `~/.claude/settings.json`:

```json
{
  "subagentStatusLine": { "type": "command", "command": "lumira subagent", "padding": 0 }
}
```

It's robust by design: on any unreadable or malformed payload it emits nothing and exits 0, so Claude Code falls back to its default rows — a bad render never breaks the panel. Set `LUMIRA_DEBUG=1` to log the raw payload Claude Code sends to stderr.

## Prompt cache badge

Claude Code caches your conversation's prompt between requests. While the cache is warm, each message reads that context back cheaply; once it expires, the next message has to process and write the whole context again, which costs noticeably more. The cache lives for a fixed TTL (5 minutes or 1 hour — Claude Code reports which) and every message resets the clock — so it only goes cold when you step away.

Claude Code (≥ 2.1.251) reports the cache state to the statusline, and lumira turns it into a badge on line 2. It stays **hidden while the cache is healthy** and appears only when there's something to act on:

| State | When it appears | Example | What it means |
|---|---|---|---|
| **Expiring** (yellow) | Last 10 minutes of a 1h TTL, or the last minute of a 5m one | `❄ 8m · 103k` | The cache goes cold in 8 minutes. If it does, your next message re-caches 103k tokens. |
| **Cold** (cyan) | The TTL has passed with no new message | `❄ cold · 103k` | The cache is gone. Your next message pays to re-cache 103k tokens. |
| **Miss** (orange) | For 5 minutes after a cache miss | `miss ×2 · 203k · model changed` | A request just missed the cache. See below. |

`❄` stands for the Nerd Font snowflake; emoji mode shows 🧊 and `icons: "none"` shows `cache`. When more than one state applies, cold wins over expiring, and both win over a recent miss — they're the ones still worth acting on.

**Reading a miss.** The count and the token figure are **totals for the whole session**, not for the last miss alone. `miss ×6 · 680k · idle >1h` means this session has missed the cache six times and re-cached 680k tokens across all of them — roughly 113k each. Only the cause describes the **most recent** miss:

| Cause | Meaning |
|---|---|
| `idle >1h` / `idle >5m` | The TTL expired between messages |
| `model changed` | You switched models (e.g. `/model`) — each model has its own cache |
| `tools changed` | Tools were added or removed (e.g. an MCP server connected) |
| `prompt changed` | The system prompt changed |
| `server-side` | Most likely evicted on Anthropic's side; nothing you did |

Causes Claude Code adds later show up as-is, with underscores turned into spaces.

**What to do with it.** When you see expiring, sending any message within the window keeps the cache warm. When you see cold, decide whether the old context is still worth its re-cache cost: if it is, carry on — you pay once and the cache is warm again; if not, `/compact` or a fresh session re-caches far less. A climbing miss total is a hint that long sessions with frequent breaks are getting expensive.

**Countdown vs. clock time.** Claude Code only redraws the statusline when something happens, so a countdown would freeze while you're away. lumira shows the minute countdown only when it knows the line redraws at least once a minute — `refreshInterval` ≤ 60 in lumira's own config, applied with `lumira install` (see [Manual setup](#manual-setup)); a value set only in `settings.json` isn't visible to lumira. Otherwise the badge shows the clock time the cache expires (`❄ 14:26 · 103k`), which stays correct however long the line goes without a redraw.

The badge tracks the main session only — subagents keep their own caches and aren't counted — and appears after the first response of a session. Toggle with `display.promptCache` (on in `full` and `balanced`, off in `minimal`). It's independent of the cache hit rate widget (`87%⚡`), which measures the current turn; both can show after a miss.

## Compact warning

Claude Code compacts the conversation on its own once it fills a *compaction window*, and that window is not always the model's full context: current 1M models compact near 400K tokens by default (about 367K), and you can set another size with `/autocompact`, `autoCompactWindow` or `CLAUDE_CODE_AUTO_COMPACT_WINDOW`. A red `⚠` next to the context bar means **compaction is close — roughly the last 10K tokens before it happens.** It's your cue to wrap up the thought, or run `/compact` yourself with a focus, instead of letting the automatic one pick what to keep.

How lumira knows the window:

- **Claude Code 2.1.336 or later:** `used_percentage` is measured against the compaction window, so lumira works the window out from it. It covers every way of setting the window, including `/autocompact`. The glyph can only appear once that percentage is 50 or more.
- **Older versions:** lumira uses `CLAUDE_CODE_AUTO_COMPACT_WINDOW` if it's set in Claude Code's environment — a token count like Claude Code's own (`200000`, `200k`, `1M`) — and otherwise the old rule of about 84% of a 200K window. That fallback is wrong for 1M models on versions before 2.1.336.
- **Qwen Code:** 5 points before its 70% default, unchanged.

Two things to know. The glyph can show up to about 5K tokens early (the percentage Claude Code reports is a rounded integer), and the 33K tokens lumira assumes Claude Code keeps free below the window is inferred from its documentation, not a documented constant. And the context bar's colours (orange at 65%, red at 78%) still measure the **full** window, so on a 400K or 500K compaction window the bar can be green while `⚠` is lit — trust the glyph.

## Powerline

`style: "powerline"` (or `--powerline`) renders the statusline with colored segment backgrounds and glyph separators inspired by powerline-go / oh-my-posh. Available separator presets via `powerline.style` (or `--powerline-style=<name>`):

| Style | Look |
|---|---|
| `arrow` | classic right-pointing triangle separator (default) |
| `flame` | wavy flame-shaped separator |
| `slant` | forward-slanting separator |
| `round` | rounded caps at line ends + thin internal separators |
| `diamond` | each segment isolated as its own pill with rounded caps |
| `compatible` | unicode `▶` separator (no Nerd Font required) |
| `plain` | no separator glyphs — just colored blocks |
| `auto` | picks `arrow` if Nerd Font icons are configured, else `compatible` |

### Hyperlinks (OSC 8)

The directory on line 1 becomes a clickable `file://` link, and the version tag links to its npm release page on terminals that support [OSC 8](https://gist.github.com/egmontkob/eb114294efbcd5adb1944c9f3cb5feda) (iTerm2, WezTerm, Kitty, Alacritty, VS Code terminal, tmux ≥3.4 with passthrough). Other terminals show plain text. Auto-disabled in `Apple_Terminal` (which leaks markers) and `TERM=dumb`.

```bash
NO_HYPERLINKS=1 claude    # disable
FORCE_HYPERLINK=1 claude  # force-enable (overrides denylist)
```

### Qwen Code

Lumira auto-detects the platform. In Qwen Code sessions, the renderer automatically switches to single-line output regardless of your configured layout — Qwen only displays the first statusline row, so lumira fits everything (model, branch, context bar, cost, cached tokens, thoughts) into one line. **No configuration needed:** the same `config.json` serves both Claude Code and Qwen Code.

## Configuration

Create `~/.config/lumira/config.json` — every field is optional, an empty file gets you the `balanced` preset defaults. Preset, theme, icons, style, layout, per-widget `display.*` toggles, context-bar thresholds, and every CLI flag are documented in **[docs/configuration.md](docs/configuration.md)**.

### Debugging

Set `LUMIRA_DEBUG=1` to trace parser decisions on stderr — cache hits, GSD state-file resolution, MCP server loads. Useful when investigating "why doesn't X show up?" reports. Stdout stays clean so it doesn't corrupt the statusline.

```bash
LUMIRA_DEBUG=1 claude    # or export LUMIRA_DEBUG=1
```

## Performance

Claude Code starts lumira as a new process on every update: a new message, or the `refreshInterval` timer when you set one. So the cost of the statusline is the cost of one start, times how often it runs.

- **A start costs roughly 0.15–0.2 s of CPU**, whatever the preset. Toggling widgets off barely changes it; on the author's machine the `minimal` preset was within noise of `full`.
- **The session transcript is read incrementally.** Lumira keeps a small checkpoint per transcript in `~/.cache/lumira/transcripts/` and, on the next update, parses only the bytes added since. A 120 MB session costs about 0.2 s per update instead of about 2.7 s. The checkpoint holds fragments of your tool inputs (commands, file paths), so the directory is `0700` and the files `0600`. It is safe to delete: lumira rebuilds it on the next update, and also does so by itself if the transcript was replaced or rewritten.
- **The transcript is skipped entirely** in the minimal layout (the `minimal` preset, a terminal under 70 columns on `layout: "auto"`, or Qwen Code) when `display.tools`, `display.agents` and `display.todos` are all `false`. The multiline layout always needs it: line 1 shows the active todo, and line 2 the compaction count and effort.
- **`git status` is cached for 15 s**, so the branch and the staged/modified counts can lag by up to that long.

### Choosing `refreshInterval`

`refreshInterval` (seconds, in `config.json`; copied into `settings.json` by `lumira install`) makes Claude Code re-run lumira on a timer, on top of the updates it already triggers. It is off by default. Each tick is one start, so a short interval multiplied by several open sessions adds up: three sessions at `5` is about 36 starts a minute, at `30` about 6 plus the event-driven ones.

| Interval | Use it when |
|---|---|
| unset | You only need the statusline to change when something happens. |
| `30` | A good default if you want clocks (rate-limit resets, prompt-cache countdown) to keep moving. |
| `5` or less | You want near-live clocks and don't mind the CPU. |

The prompt-cache minute countdown needs `refreshInterval` ≤ 60; see [Prompt cache badge](#prompt-cache-badge). Set `LUMIRA_DEBUG=1` to see whether an update resumed from a checkpoint.

## Custom Widgets

Render your own shell commands as statusline segments on any line — disabled by default, one command (`lumira widget enable`) turns it on. Output can map to an icon/color per value range (`valueMap`), same idea as the built-in rate-limit battery glyph. A widget is a single, self-contained JSON object — copy-paste-shareable, no import/registry needed. Full field reference, `valueMap` details, and ready-to-copy examples: **[docs/custom-widgets.md](docs/custom-widgets.md)**.

<sub>Was called "Custom Commands" (`customCommands`/`lumira custom`) — both names keep working as permanent aliases.</sub>

## Contributing

PRs welcome — particularly for new themes (one of the most common contribution paths). See [CONTRIBUTING.md](CONTRIBUTING.md) for the branching model, theme submission walkthrough, and the contrast-guard CI step that runs on every theme PR.

### What's next

- **Themes** — community theme contributions welcome via the theme PR template.
- **Backlog** — incremental transcript parsing for very large sessions (deferred; full re-parse stays under budget for real-world transcripts).

CLI flags, preset names, and the config schema have been stable since v1.0 — additive changes only.

For security issues, see [SECURITY.md](SECURITY.md).

## Credits

Migrated from [claude-setup](https://github.com/cativo23/claude-setup) statusline.

Theme palettes drawn from upstream specs: [Dracula](https://draculatheme.com), [Nord](https://www.nordtheme.com), [Tokyo Night](https://github.com/folke/tokyonight.nvim), [Catppuccin](https://catppuccin.com), [Monokai](https://monokai.pro), [Gruvbox](https://github.com/morhetz/gruvbox), [Solarized](https://ethanschoonover.com/solarized).

## License

MIT © [Carlos Cativo](https://github.com/cativo23) — see [LICENSE](LICENSE) for the full text.
