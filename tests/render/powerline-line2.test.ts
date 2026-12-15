import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderPowerlineLine2 } from '../../src/render/powerline-line2.js';
import { createColors } from '../../src/render/colors.js';
import { stripAnsi } from '../../src/render/colors.js';
import { resolveIcons } from '../../src/render/icons.js';
import { normalize } from '../../src/normalize.js';
import { DEFAULT_CONFIG, DEFAULT_DISPLAY, EMPTY_GIT, EMPTY_TRANSCRIPT } from '../../src/types.js';
import type { RenderContext } from '../../src/types.js';
import { EMOJI_ICONS, NO_ICONS } from '../../src/render/icons.js';
import { DEFAULT_POWERLINE_PALETTE } from '../../src/themes.js';

function makeCtx(overrides: Partial<RenderContext> = {}): RenderContext {
  const rawInput = {
    model: 'Claude Sonnet 4.6',
    session_id: 'test',
    context_window: { used_percentage: 42, remaining_percentage: 58, total_input_tokens: 12000, total_output_tokens: 1800 },
    cost: { total_cost_usd: 0.42, total_duration_ms: 185000 },
  };
  return {
    input: normalize(rawInput),
    git: { ...EMPTY_GIT },
    transcript: { ...EMPTY_TRANSCRIPT },
    tokenSpeed: null,
    memory: null,
    gsd: null,
    mcp: null,
    cols: 120,
    config: { ...DEFAULT_CONFIG, display: { ...DEFAULT_DISPLAY } },
    icons: resolveIcons('nerd'),
    ...overrides,
  };
}

const c = createColors('truecolor', null);

describe('renderPowerlineLine2', () => {
  afterEach(() => vi.useRealTimers());

  it('renders context bar segment in truecolor', () => {
    const ctx = makeCtx();
    const out = renderPowerlineLine2(ctx, 'truecolor', null, c);
    expect(out).toBeTruthy();
    expect(out).toContain('\x1b[48;2;');
    expect(out.endsWith('\x1b[0m')).toBe(true);
  });

  it('renders cost segment when cost is present', () => {
    const ctx = makeCtx();
    const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
    expect(out).toContain('$');
  });

  it('uses context_window_size as capacity, not back-derived from cumulative input', () => {
    // total_input_tokens (957k) is cumulative; real context = 18% of 1M = 180k.
    // Pre-fix would have shown 957k/5.3M (back-derived from 957k/0.18).
    const rawInput = {
      model: 'Claude Sonnet 4.6',
      session_id: 'test',
      context_window: {
        used_percentage: 18,
        remaining_percentage: 82,
        total_input_tokens: 957000,
        total_output_tokens: 1656000,
        context_window_size: 1000000,
      },
      cost: { total_cost_usd: 0.42, total_duration_ms: 185000 },
    };
    const ctx = makeCtx({ input: normalize(rawInput) });
    const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
    expect(out).toContain('180k/1.0M');
    expect(out).not.toContain('5.3M');
    expect(out).not.toContain('957k/');
  });

  it('returns empty string when all display toggles are off', () => {
    const ctx = makeCtx({
      config: {
        ...DEFAULT_CONFIG,
        display: {
          ...DEFAULT_DISPLAY,
          contextBar: false,
          contextTokens: false,
          cost: false,
          duration: false,
          rateLimits: false,
          tokens: false,
          cacheMetrics: false,
          burnRate: false,
          mcp: false,
          vim: false,
          effort: false,
        },
      },
    });
    const out = renderPowerlineLine2(ctx, 'truecolor', null, c);
    expect(out).toBe('');
  });

  it('projects to 256-color escapes in 256 mode', () => {
    const ctx = makeCtx();
    const out = renderPowerlineLine2(ctx, '256', null, c);
    expect(out).toMatch(/\x1b\[48;5;\d+m/);
    expect(out).not.toContain('\x1b[48;2;');
  });

  // Battery glyph in the rate-limit segment — mirrors the line2.test.ts coverage
  // so the powerline path is not silently regressed when the glyph mapping moves.
  describe('parity segments', () => {
    it('tokens segment appears when display.tokens true and input has token counts', () => {
      const rawInput = {
        model: 'Claude Sonnet 4.6',
        session_id: 'test',
        context_window: { used_percentage: 42, remaining_percentage: 58, total_input_tokens: 50000, total_output_tokens: 5000 },
        cost: { total_cost_usd: 0.42, total_duration_ms: 185000 },
      };
      const ctx = makeCtx({
        input: normalize(rawInput),
        config: { ...DEFAULT_CONFIG, display: { ...DEFAULT_DISPLAY, tokens: true } },
      });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      // Should contain ↑ or ↓ token indicators
      expect(out).toMatch(/↑|↓/);
    });

    it('cacheMetrics segment appears when display.cacheMetrics true and input has cacheHitRate', () => {
      const rawInput = {
        model: 'claude-code',
        session_id: 'test',
        context_window: { used_percentage: 42, remaining_percentage: 58, total_input_tokens: 50000, total_output_tokens: 5000 },
        cost: { total_cost_usd: 0.42, total_duration_ms: 185000 },
        usage: { input_tokens: 5000, output_tokens: 1000, cache_read_input_tokens: 4000, cache_creation_input_tokens: 1000 },
      };
      // Directly set cacheHitRate on the normalized input
      const normalizedInput = normalize(rawInput);
      // Patch cacheHitRate in since the test payload may not trigger the parser logic
      const patchedInput = { ...normalizedInput, cacheHitRate: 75 };
      const ctx = makeCtx({
        input: patchedInput,
        config: { ...DEFAULT_CONFIG, display: { ...DEFAULT_DISPLAY, cacheMetrics: true } },
      });
      const raw = renderPowerlineLine2(ctx, 'truecolor', null, c);
      const out = stripAnsi(raw);
      // New format: N%⚡ (no 'cache' prefix)
      expect(out).toContain('75%');
      expect(out).not.toContain('cache 75%');
      // Lock yellow-tier bg: 75% sits in the [70, 90) range and must keep
      // DEFAULT_POWERLINE_PALETTE.versionBg as its background, matching pre-escalation behavior.
      expect(raw).toContain('\x1b[48;2;64;64;72m');
    });

    it('burnRate segment appears next to cost when display.burnRate true', () => {
      const rawInput = {
        model: 'Claude Sonnet 4.6',
        session_id: 'test',
        context_window: { used_percentage: 42, remaining_percentage: 58, total_input_tokens: 12000, total_output_tokens: 1800 },
        cost: { total_cost_usd: 0.42, total_duration_ms: 185000 },
      };
      const ctx = makeCtx({
        input: normalize(rawInput),
        config: { ...DEFAULT_CONFIG, display: { ...DEFAULT_DISPLAY, cost: true, burnRate: true } },
      });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      // burnRate formatted as $/h or $/min — check for $/
      expect(out).toMatch(/\$.*\/[hm]/);
    });

    it('cache hit rate renders as N%⚡ in powerline segment (no "cache" prefix)', () => {
      const patchedInput = { ...makeCtx().input, cacheHitRate: 85 };
      const ctx = makeCtx({
        input: patchedInput,
        config: { ...DEFAULT_CONFIG, display: { ...DEFAULT_DISPLAY, cacheMetrics: true } },
      });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).toContain('85%');
      expect(out).not.toContain('cache 85%');
    });

    it('cache hit rate hidden in powerline when >=90% (alarm-mode)', () => {
      const patchedInput = { ...makeCtx().input, cacheHitRate: 99 };
      const ctx = makeCtx({
        input: patchedInput,
        config: { ...DEFAULT_CONFIG, display: { ...DEFAULT_DISPLAY, cacheMetrics: true } },
      });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).not.toMatch(/\d+%⚡/);
    });

    it('pace delta segment appears when fiveHour window has sufficient data', () => {
      const pinnedNow = 1_700_000_000_000;
      vi.useFakeTimers({ now: pinnedNow });
      const nowSec = pinnedNow / 1000;
      const resetsAt = nowSec + 3 * 3600; // 2h elapsed of a 5h window
      const rawInput = {
        model: 'Claude Sonnet 4.6',
        session_id: 'test',
        context_window: { used_percentage: 42, remaining_percentage: 58, total_input_tokens: 12000, total_output_tokens: 1800 },
        cost: { total_cost_usd: 0.42, total_duration_ms: 185000 },
        rate_limits: { five_hour: { used_percentage: 60, resets_at: resetsAt } },
      };
      const ctx = makeCtx({ input: normalize(rawInput) });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      // delta = 60 - 40 = +20%
      expect(out).toContain('+20%');
    });
  });

  describe('cache color escalation', () => {
    // DEFAULT_POWERLINE_PALETTE values (theme=null path).
    // The escape format is \x1b[48;2;R;G;Bm — produced by powerline.ts:61-62.
    const bg = (rgb: { r: number; g: number; b: number }) => `\x1b[48;2;${rgb.r};${rgb.g};${rgb.b}m`;
    const VERSION_BG = { r: 64, g: 64, b: 72 };
    const TASK_BG = { r: 128, g: 96, b: 24 };
    const BRANCH_DIRTY_BG = { r: 160, g: 40, b: 40 };

    function cacheCtx(rate: number) {
      const base = makeCtx();
      // Disable every other display toggle so the only bg escape in the
      // output belongs to the cache segment. Otherwise `cost` (taskBg) and
      // `mcp` (taskBg) would make orange-tier assertions pass spuriously.
      return makeCtx({
        input: { ...base.input, cacheHitRate: rate },
        config: {
          ...DEFAULT_CONFIG,
          display: {
            ...DEFAULT_DISPLAY,
            cacheMetrics: true,
            contextBar: false,
            contextTokens: false,
            cost: false,
            burnRate: false,
            tokens: false,
            rateLimits: false,
            paceDelta: false,
            mcp: false,
            vim: false,
            effort: false,
          },
        },
      });
    }

    it('yellow tier lower boundary (70%) renders with versionBg', () => {
      const raw = renderPowerlineLine2(cacheCtx(70), 'truecolor', null, c);
      expect(raw).toContain(bg(VERSION_BG));
      expect(stripAnsi(raw)).toContain('70%');
    });

    it('orange tier upper boundary (69%) escalates to taskBg', () => {
      const raw = renderPowerlineLine2(cacheCtx(69), 'truecolor', null, c);
      expect(raw).toContain(bg(TASK_BG));
      expect(stripAnsi(raw)).toContain('69%');
    });

    it('orange tier lower boundary (40%) renders with taskBg', () => {
      const raw = renderPowerlineLine2(cacheCtx(40), 'truecolor', null, c);
      expect(raw).toContain(bg(TASK_BG));
      expect(stripAnsi(raw)).toContain('40%');
    });

    it('blinkRed tier upper boundary (39%) escalates to branchDirtyBg', () => {
      const raw = renderPowerlineLine2(cacheCtx(39), 'truecolor', null, c);
      expect(raw).toContain(bg(BRANCH_DIRTY_BG));
      expect(stripAnsi(raw)).toContain('39%');
    });

    it('blinkRed tier deep (30%) renders with branchDirtyBg', () => {
      const raw = renderPowerlineLine2(cacheCtx(30), 'truecolor', null, c);
      expect(raw).toContain(bg(BRANCH_DIRTY_BG));
      expect(stripAnsi(raw)).toContain('30%');
    });
  });

  describe('config health hints', () => {
    it('renders GSD-missing info hint when gsd is on but no .planning/STATE.md found', () => {
      // This is the only health hint reachable in powerline mode (powerline requires
      // truecolor/256, so named-color hints are never shown through this path).
      // gsd:true + cwd with no STATE.md → getConfigHealth returns the info hint.
      const ctx = makeCtx({
        input: { ...normalize({ model: 'Claude', session_id: 't', context_window: { used_percentage: 10, remaining_percentage: 90, total_input_tokens: 0, total_output_tokens: 0 } }), cwd: '/tmp' },
        config: {
          ...DEFAULT_CONFIG,
          display: { ...DEFAULT_DISPLAY, health: true },
          colors: { mode: 'truecolor' },
          gsd: true,
        },
      });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).toContain('ℹ');
      expect(out).toContain('GSD on but no .planning/STATE.md found');
    });

    it('does not render health hints when display.health is false', () => {
      const ctx = makeCtx({
        input: { ...normalize({ model: 'Claude', session_id: 't', context_window: { used_percentage: 10, remaining_percentage: 90, total_input_tokens: 0, total_output_tokens: 0 } }), cwd: '/tmp' },
        config: {
          ...DEFAULT_CONFIG,
          display: { ...DEFAULT_DISPLAY, health: false },
          colors: { mode: 'truecolor' },
          gsd: true,
        },
      });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).not.toContain('ℹ');
    });

    it('does not render health hints when getConfigHealth returns no hints', () => {
      // truecolor + no theme + no gsd → getConfigHealth returns []
      const ctx = makeCtx({
        config: {
          ...DEFAULT_CONFIG,
          display: { ...DEFAULT_DISPLAY, health: true },
          colors: { mode: 'truecolor' },
          gsd: false,
        },
      });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).not.toMatch(/[⚠ℹ]/);
    });
  });

  describe('rate-limit battery glyph', () => {
    function ctxWithRateLimit(usedPercentage: number, iconMode: 'nerd' | 'emoji' | 'none' = 'nerd') {
      const rawInput = {
        model: 'Claude Sonnet 4.6',
        session_id: 'test',
        context_window: { used_percentage: 42, remaining_percentage: 58, total_input_tokens: 12000, total_output_tokens: 1800 },
        cost: { total_cost_usd: 0.42, total_duration_ms: 185000 },
        rate_limits: { five_hour: { used_percentage: usedPercentage } },
      };
      const icons = iconMode === 'emoji' ? EMOJI_ICONS : iconMode === 'none' ? NO_ICONS : resolveIcons('nerd');
      return makeCtx({ input: normalize(rawInput), icons });
    }

    it('renders nerd-mode battery glyph at 78% in the 5h rate-limit segment', () => {
      const out = stripAnsi(renderPowerlineLine2(ctxWithRateLimit(78), 'truecolor', null, c));
      expect(out).toContain('\u{F0080}'); // battery_70 bucket
      expect(out).toContain('78%(5h)');
    });

    it('renders alert glyph at 100% ceiling in powerline rate-limit segment', () => {
      const out = stripAnsi(renderPowerlineLine2(ctxWithRateLimit(100), 'truecolor', null, c));
      expect(out).toContain('\u{F0083}'); // battery_alert
    });

    it('rounds 99.7 up to 100 — glyph matches the displayed text', () => {
      const out = stripAnsi(renderPowerlineLine2(ctxWithRateLimit(99.7), 'truecolor', null, c));
      expect(out).toContain('\u{F0083}'); // alert, NOT battery_90
      expect(out).toContain('100%(5h)');  // text rounds up too
    });

    it('renders emoji-mode 🪫 at >=85% rate-limit', () => {
      const out = stripAnsi(renderPowerlineLine2(ctxWithRateLimit(90, 'emoji'), 'truecolor', null, c));
      expect(out).toContain('\u{1FAAB}');
    });

    it('does not render rate-limit segment when usedPercentage is NaN', () => {
      const out = stripAnsi(renderPowerlineLine2(ctxWithRateLimit(NaN), 'truecolor', null, c));
      expect(out).not.toContain('NaN');
      expect(out).not.toContain('(5h)');
    });

    it('does not render rate-limit segment below 50% gate', () => {
      const out = stripAnsi(renderPowerlineLine2(ctxWithRateLimit(49), 'truecolor', null, c));
      expect(out).not.toContain('(5h)');
    });

    it('renders sevenDay window with correct label and battery glyph', () => {
      const rawInput = {
        model: 'Claude Sonnet 4.6',
        session_id: 'test',
        context_window: { used_percentage: 42, remaining_percentage: 58, total_input_tokens: 12000, total_output_tokens: 1800 },
        cost: { total_cost_usd: 0.42, total_duration_ms: 185000 },
        rate_limits: { seven_day: { used_percentage: 78 } },
      };
      const ctx = makeCtx({ input: normalize(rawInput), icons: resolveIcons('nerd') });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).toContain('(7d)');
      expect(out).toContain('\u{F0080}'); // battery_70 glyph for 78%
      expect(out).not.toContain('(5h)');
    });

    it('renders both fiveHour and sevenDay windows when both are above the 50% gate', () => {
      const rawInput = {
        model: 'Claude Sonnet 4.6',
        session_id: 'test',
        context_window: { used_percentage: 42, remaining_percentage: 58, total_input_tokens: 12000, total_output_tokens: 1800 },
        cost: { total_cost_usd: 0.42, total_duration_ms: 185000 },
        rate_limits: {
          five_hour: { used_percentage: 60 },
          seven_day:  { used_percentage: 90 },
        },
      };
      const ctx = makeCtx({ input: normalize(rawInput), icons: resolveIcons('nerd') });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).toContain('60%(5h)');
      expect(out).toContain('90%(7d)');
      // 5h renders before 7d (loop order)
      expect(out.indexOf('(5h)')).toBeLessThan(out.indexOf('(7d)'));
    });

    it('renders correct battery glyphs for mixed criticality (60% non-critical, 90% critical)', () => {
      const rawInput = {
        model: 'Claude Sonnet 4.6',
        session_id: 'test',
        context_window: { used_percentage: 42, remaining_percentage: 58, total_input_tokens: 12000, total_output_tokens: 1800 },
        cost: { total_cost_usd: 0.42, total_duration_ms: 185000 },
        rate_limits: {
          five_hour: { used_percentage: 60 },
          seven_day:  { used_percentage: 90 },
        },
      };
      const ctx = makeCtx({ input: normalize(rawInput), icons: resolveIcons('nerd') });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).toContain('\u{F0082}'); // battery_90 glyph for 90% (7d)
      expect(out).toContain('\u{F007F}'); // battery_60 glyph for 60% (5h)
    });
  });

  describe('quota projection warning (7d)', () => {
    function ctxWith7dProjection(usedPercentage: number, elapsedSec: number, toggles: Partial<typeof DEFAULT_DISPLAY> = {}) {
      const pinnedNow = 1_700_000_000_000;
      vi.useFakeTimers({ now: pinnedNow });
      const nowSec = pinnedNow / 1000;
      const resetsAt = nowSec + (7 * 24 * 3600 - elapsedSec);
      const rawInput = {
        model: 'Claude Sonnet 4.6',
        session_id: 'test',
        context_window: { used_percentage: 42, remaining_percentage: 58, total_input_tokens: 12000, total_output_tokens: 1800 },
        cost: { total_cost_usd: 0.42, total_duration_ms: 185000 },
        rate_limits: { seven_day: { used_percentage: usedPercentage, resets_at: resetsAt } },
      };
      return makeCtx({
        input: normalize(rawInput),
        config: { ...DEFAULT_CONFIG, display: { ...DEFAULT_DISPLAY, ...toggles } },
      });
    }

    it('appends ⚠ ~Xh projection inside the 7d segment when it will exhaust before reset', () => {
      // 1d elapsed of 7d, 50% used → TTE = 24h → ⚠ ~24h (24h is NOT <12h boundary).
      const ctx = ctxWith7dProjection(50, 86400);
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).toContain('50%(7d)');
      expect(out).toContain('⚠ ~24h');
    });

    it('uses 🔥 critical icon when projection < 12h', () => {
      // 1d elapsed of 7d (clears the 10% elapsed floor), 80% used (clears the
      // usage floor) → TTE = 6h → 🔥
      const ctx = ctxWith7dProjection(80, 86400);
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).toContain('🔥 ~6h');
    });

    it('hides projection when display.quotaProjection toggle is off', () => {
      const ctx = ctxWith7dProjection(50, 86400, { quotaProjection: false });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).toContain('50%(7d)');
      expect(out).not.toContain('⚠ ~');
      expect(out).not.toContain('🔥 ~');
    });

    it('no projection when sevenDay has no resetsAt', () => {
      const rawInput = {
        model: 'Claude Sonnet 4.6',
        session_id: 'test',
        context_window: { used_percentage: 42, remaining_percentage: 58, total_input_tokens: 12000, total_output_tokens: 1800 },
        cost: { total_cost_usd: 0.42, total_duration_ms: 185000 },
        rate_limits: { seven_day: { used_percentage: 70 } }, // no resets_at
      };
      const ctx = makeCtx({ input: normalize(rawInput) });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).toContain('70%(7d)');
      expect(out).not.toContain('⚠ ~');
      expect(out).not.toContain('🔥 ~');
    });

    it('hides projection when 7d will NOT exhaust before reset', () => {
      // 6d elapsed of 7d, 60% used → TTE ≈ 4d, remaining 1d → false
      const ctx = ctxWith7dProjection(60, 518400);
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).toContain('60%(7d)');
      expect(out).not.toContain('⚠ ~');
      expect(out).not.toContain('🔥 ~');
    });

    it('respects 1h minElapsed guard for 7d (no projection at 30min elapsed)', () => {
      const ctx = ctxWith7dProjection(60, 1800);
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).toContain('60%(7d)');
      expect(out).not.toContain('⚠ ~');
      expect(out).not.toContain('🔥 ~');
    });

    it('does NOT add projection to 5h segment — pace delta carries that signal', () => {
      const pinnedNow = 1_700_000_000_000;
      vi.useFakeTimers({ now: pinnedNow });
      const nowSec = pinnedNow / 1000;
      const resetsAt = nowSec + (5 * 3600 - 3600);
      const rawInput = {
        model: 'Claude Sonnet 4.6',
        session_id: 'test',
        context_window: { used_percentage: 42, remaining_percentage: 58, total_input_tokens: 12000, total_output_tokens: 1800 },
        cost: { total_cost_usd: 0.42, total_duration_ms: 185000 },
        rate_limits: { five_hour: { used_percentage: 60, resets_at: resetsAt } },
      };
      const ctx = makeCtx({ input: normalize(rawInput) });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).toContain('60%(5h)');
      const fhPos = out.indexOf('60%(5h)');
      const segmentTail = out.slice(fhPos, fhPos + 40);
      expect(segmentTail).not.toContain('⚠ ~');
      expect(segmentTail).not.toContain('🔥 ~');
    });

    // ── Standalone projection segment (badge-decoupled) ────────────────────
    //
    // Mirrors line2.ts: when usedPercentage < 50 the 7d badge is suppressed,
    // but a projection that predicts exhaustion before reset must still
    // surface — as a dedicated powerline segment.

    it.each([
      // 1d elapsed of 7d (clears the 10% elapsed floor), 25% used (clears the
      // usage floor, still < 50% badge gate) → TTE = 3d, ⚠ tier.
      { label: '⚠ warning tier renders standalone when below 50%', usedPct: 25, elapsedSec: 86400, expectedWarning: '⚠ ~3d', badgeVisible: false },
      // Note: a standalone 🔥 (badge hidden, < 50% used) is no longer reachable —
      // clearing the 10% elapsed floor forces usedPct > ~58% for TTE < 12h, which
      // means the badge is always visible by the time the alarm is critical.
      { label: '🔥 critical tier renders red (badge now visible — no longer reachable standalone)', usedPct: 70, elapsedSec: 64800, expectedWarning: '🔥 ~7h', badgeVisible: true },
    ])('$label', ({ usedPct, elapsedSec, expectedWarning, badgeVisible }) => {
      const ctx = ctxWith7dProjection(usedPct, elapsedSec);
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      if (badgeVisible) {
        expect(out).toContain(`${usedPct}%(7d)`);
      } else {
        expect(out).not.toContain(`${usedPct}%(7d)`);
      }
      expect(out).toContain(expectedWarning);
    });

    it('attaches projection to 7d segment when usedPercentage >= 50 (no duplicate standalone)', () => {
      const ctx = ctxWith7dProjection(50, 86400);
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).toContain('50%(7d)');
      expect(out).toContain('⚠ ~24h');
      const matches = out.match(/⚠ ~/g) ?? [];
      expect(matches.length).toBe(1);
    });

    it('does not render standalone when projection does not predict exhaustion (below 50%)', () => {
      // 6d elapsed of 7d, 10% used → TTE far exceeds remaining → no warning
      const ctx = ctxWith7dProjection(10, 518400);
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).not.toContain('10%(7d)');
      expect(out).not.toContain('⚠ ~');
      expect(out).not.toContain('🔥 ~');
    });

    // The projection signal is independent of `display.rateLimits` (mirrors
    // pace-delta). Users who hide rate-limit badges still benefit from the
    // exhaustion warning.
    it('renders standalone projection even when display.rateLimits is off (independent toggles)', () => {
      // 1d elapsed of 7d, 60% used → would normally attach, but rateLimits is
      // off so the badge is suppressed. Warning must surface standalone.
      const ctx = ctxWith7dProjection(60, 86400, { rateLimits: false });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).not.toContain('60%(7d)');
      expect(out).toContain('⚠ ~');
    });

    // ── ANSI/bg robustness (post-second-review tightening) ─────────────────
    //
    // The previous projection tests all stripped ANSI before asserting, so a
    // future change that drops the inline colour wrap or flattens the severity
    // bg to a neutral palette slot would not be caught. These tests lock both.

    it('attached projection in 7d segment carries inline yellow ANSI wrap (⚠ tier)', () => {
      // 1d elapsed of 7d, 50% used → ⚠ ~24h, badge visible at >=50%.
      // Module-level `c` is truecolor — yellow emits \x1b[38;2;255;255;0m.
      const ctx = ctxWith7dProjection(50, 86400);
      const raw = renderPowerlineLine2(ctx, 'truecolor', null, c);
      expect(raw).toContain('\x1b[38;2;255;255;0m⚠ ~24h\x1b[22;23;24;25;27;28;29;39;55m');
    });

    it('attached projection in 7d segment carries inline red ANSI wrap (🔥 tier)', () => {
      // 1d elapsed of 7d (clears the 10% elapsed floor), 80% used → TTE 6h → 🔥. Badge visible at >=50%.
      // Note: createColors keeps `red` in named mode even when overall mode is
      // truecolor (colors.ts:53 spread leaves red/blinkRed at \x1b[31m). The
      // assertion tracks the actual emitted escape, not the theoretical
      // truecolor red.
      const ctx = ctxWith7dProjection(80, 86400);
      const raw = renderPowerlineLine2(ctx, 'truecolor', null, c);
      expect(raw).toContain('\x1b[31m🔥 ~6h\x1b[22;23;24;25;27;28;29;39;55m');
    });

    it('standalone ⚠ emits TASK_BG', () => {
      // Default truecolor palette values (theme=null path, see themes.ts).
      const TASK_BG = '\x1b[48;2;128;96;24m';

      // Note: a standalone 🔥 (BRANCH_DIRTY_BG, badge hidden below 50%) is no
      // longer reachable now that computeQuotaProjection requires the 10%
      // elapsed floor — clearing it forces usedPct > ~58% for TTE < 12h, so
      // the badge is always visible (attached, not standalone) by the time
      // the alarm is critical. See the equivalent inline-ANSI test above for
      // the attached-badge 🔥 case.

      // 1d elapsed of 7d (clears the 10% elapsed floor), 25% used (clears the
      // usage floor, still < 50% badge gate) → TTE 3d → ⚠ ~3d standalone.
      // `cost: false` disables the cost segment (which also emits TASK_BG) so
      // the assertion locks the standalone ⚠ segment's bg specifically. Without
      // this gate the test would pass even if the standalone ⚠ used a
      // different bg.
      const warnCtx = ctxWith7dProjection(25, 86400, { cost: false });
      const warnRaw = renderPowerlineLine2(warnCtx, 'truecolor', null, c);
      expect(warnRaw).toContain('⚠ ~3d');
      expect(warnRaw).toContain(TASK_BG);
    });

    // Priority 86 (standalone 🔥 > 5h critical's 85) is dead code as of the
    // false-positive guards in computeQuotaProjection: a standalone 🔥 (badge
    // hidden below 50%) now requires usedPct > ~58% to hit TTE < 12h, which is
    // a contradiction — the badge would already be visible. The branch is left
    // in place (not deleted) in case a future rolling-window burn estimate
    // (see the burn-rate design discussion) makes a genuine sub-50%-but-urgent
    // trajectory reachable again; if that lands, restore a real version of this
    // test. Until then there is no live input that exercises priority 86, so it
    // can't be asserted here without hand-constructing a QuotaProjection object
    // and bypassing computeQuotaProjection entirely, which would test the eviction
    // math rather than a real scenario.
    it.skip('standalone 🔥 outlives 5h critical under narrow-cols eviction (unreachable since the false-positive guards landed — see comment above)', () => {});
  });

  describe('apiLatency widget', () => {
    // DEFAULT_POWERLINE_PALETTE bg values (theme=null path).
    const bg = (rgb: { r: number; g: number; b: number }) => `\x1b[48;2;${rgb.r};${rgb.g};${rgb.b}m`;
    const DIR_BG = { r: 48, g: 72, b: 128 };    // healthy + notable
    const TASK_BG = { r: 128, g: 96, b: 24 };   // warn
    const BRANCH_DIRTY_BG = { r: 160, g: 40, b: 40 }; // critical

    function apiLatencyCtx(apiDurationMs: number | undefined, durationMs = 60000, toggleOn = true): RenderContext {
      const base = makeCtx();
      const patchedInput = {
        ...base.input,
        durationMs,
        apiDurationMs,
      };
      return makeCtx({
        input: patchedInput,
        config: {
          ...DEFAULT_CONFIG,
          display: {
            ...DEFAULT_DISPLAY,
            apiLatency: toggleOn,
            // Disable segments that share bg slots so assertions are unambiguous.
            contextBar: false,
            contextTokens: false,
            cost: false,
            burnRate: false,
            tokens: false,
            rateLimits: false,
            paceDelta: false,
            cacheMetrics: false,
            mcp: false,
            vim: false,
            effort: false,
          },
        },
      });
    }

    it('should_emit_segment_with_priority_65_text_API_N_percent', () => {
      // 15000ms / 60000ms = 25%
      const ctx = apiLatencyCtx(15000, 60000);
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).toContain('API 25%');
    });

    it('should_omit_segment_when_disabled', () => {
      const ctx = apiLatencyCtx(15000, 60000, false);
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).not.toContain('API ');
    });

    it('should_omit_segment_when_apiDurationMs_is_undefined', () => {
      const ctx = apiLatencyCtx(undefined, 60000);
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).not.toContain('API ');
    });

    it.each([
      // healthy: <40% → dirBg
      { label: 'healthy (25%) uses dirBg', apiMs: 15000, durationMs: 60000, expectedBg: DIR_BG },
      // notable: 40-69% → dirBg
      { label: 'notable (55%) uses dirBg', apiMs: 33000, durationMs: 60000, expectedBg: DIR_BG },
      // warn: 70-89% → taskBg
      { label: 'warn (80%) uses taskBg', apiMs: 48000, durationMs: 60000, expectedBg: TASK_BG },
      // critical: >=90% → branchDirtyBg
      { label: 'critical (90%) uses branchDirtyBg', apiMs: 54000, durationMs: 60000, expectedBg: BRANCH_DIRTY_BG },
    ])('should_escalate_bg_through_tiers: $label', ({ apiMs, durationMs, expectedBg }) => {
      const ctx = apiLatencyCtx(apiMs, durationMs);
      const raw = renderPowerlineLine2(ctx, 'truecolor', null, c);
      expect(raw).toContain(bg(expectedBg));
      expect(stripAnsi(raw)).toContain('API ');
    });
  });

  // ── Custom commands (issue #143 phase 3) ─────────────────────────
  describe('custom commands', () => {
    it('renders an ok command on line 2 as a powerline segment', () => {
      const ctx = makeCtx({
        customCommands: [{ id: 'foo', text: 'BUILD', state: 'ok', line: 2, ansi: false }],
      });
      const raw = renderPowerlineLine2(ctx, 'truecolor', null, c);
      // Segment text should appear; bg escapes also present (truecolor mode).
      expect(stripAnsi(raw)).toContain('BUILD');
      expect(raw).toContain('\x1b[48;2;');
    });

    it('does not render a command for a different line', () => {
      const ctx = makeCtx({
        customCommands: [{ id: 'foo', text: 'NOTHERE', state: 'ok', line: 1, ansi: false }],
      });
      const raw = renderPowerlineLine2(ctx, 'truecolor', null, c);
      expect(stripAnsi(raw)).not.toContain('NOTHERE');
    });

    it('drops hidden state outputs', () => {
      const ctx = makeCtx({
        customCommands: [{ id: 'foo', text: 'GONE', state: 'hidden', line: 2, ansi: false }],
      });
      const raw = renderPowerlineLine2(ctx, 'truecolor', null, c);
      expect(stripAnsi(raw)).not.toContain('GONE');
    });

    it('dims a stale command (inline dim escape)', () => {
      const ctx = makeCtx({
        customCommands: [{ id: 'foo', text: 'fading', state: 'stale', line: 2, ansi: false }],
      });
      const raw = renderPowerlineLine2(ctx, 'truecolor', null, c);
      expect(raw).toContain('\x1b[2m');
      expect(stripAnsi(raw)).toContain('fading');
    });

    it('powerline rendering does not crash on multiple custom commands', () => {
      const ctx = makeCtx({
        customCommands: [
          { id: 'a', text: 'ONE', state: 'ok', line: 2, ansi: false, color: 'green' },
          { id: 'b', text: 'TWO', state: 'ok', line: 2, ansi: false, color: 'yellow' },
        ],
      });
      const raw = renderPowerlineLine2(ctx, 'truecolor', null, c);
      const plain = stripAnsi(raw);
      expect(plain).toContain('ONE');
      expect(plain).toContain('TWO');
    });
  });

  describe('compactionCount segment (powerline-line2)', () => {
    it('renders ⊙ N segment when compactionCount > 0 and display.compactionCount is on', () => {
      const ctx = makeCtx({ transcript: { ...EMPTY_TRANSCRIPT, compactionCount: 2 } });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).toContain('⊙ 2');
    });

    it('does not render segment when compactionCount is 0', () => {
      const ctx = makeCtx({ transcript: { ...EMPTY_TRANSCRIPT, compactionCount: 0 } });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).not.toContain('⊙');
    });

    it('does not render segment when display.compactionCount is off', () => {
      const ctx = makeCtx({
        transcript: { ...EMPTY_TRANSCRIPT, compactionCount: 5 },
        config: { ...DEFAULT_CONFIG, display: { ...DEFAULT_DISPLAY, compactionCount: false } },
      });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).not.toContain('⊙');
    });

    it('uses the dirBg palette background — same visual family as contextTokens', () => {
      // DEFAULT_POWERLINE_PALETTE.dirBg = { r: 48, g: 72, b: 128 } (themes/util.ts).
      // Disable every other dirBg segment (contextTokens/tokens/paceDelta/vim) so
      // the only dirBg escape in the output belongs to the compaction segment.
      const DIR_BG = '\x1b[48;2;48;72;128m';
      const ctx = makeCtx({
        transcript: { ...EMPTY_TRANSCRIPT, compactionCount: 2 },
        config: {
          ...DEFAULT_CONFIG,
          display: {
            ...DEFAULT_DISPLAY,
            compactionCount: true,
            contextBar: false,
            contextTokens: false,
            cost: false,
            burnRate: false,
            tokens: false,
            rateLimits: false,
            paceDelta: false,
            quotaProjection: false,
            cacheMetrics: false,
            mcp: false,
            vim: false,
            effort: false,
          },
        },
      });
      const raw = renderPowerlineLine2(ctx, 'truecolor', null, c);
      expect(stripAnsi(raw)).toContain('⊙ 2');
      expect(raw).toContain(DIR_BG);
    });
  });

  describe('thinking segment', () => {
    const thinkingInput = {
      model: 'Claude Sonnet 4.6',
      session_id: 'test',
      context_window: { used_percentage: 42, remaining_percentage: 58, total_input_tokens: 12000, total_output_tokens: 1800 },
      cost: { total_cost_usd: 0.42, total_duration_ms: 185000 },
      thinking: { enabled: true },
    };

    it('shows thinking segment when thinking is enabled', () => {
      const ctx = makeCtx({ input: normalize(thinkingInput), icons: EMOJI_ICONS });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).toContain('💭');
    });

    it('hides thinking segment when display.thinking is false', () => {
      const ctx = makeCtx({
        input: normalize(thinkingInput),
        icons: EMOJI_ICONS,
        config: { ...DEFAULT_CONFIG, display: { ...DEFAULT_DISPLAY, thinking: false } },
      });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).not.toContain('💭');
    });

    it('hides thinking segment when thinking is not enabled', () => {
      const ctx = makeCtx({ icons: EMOJI_ICONS });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).not.toContain('💭');
    });
  });

  describe('fast mode segment', () => {
    const fastModeInput = {
      model: 'Claude Sonnet 4.6',
      session_id: 'test',
      context_window: { used_percentage: 42, remaining_percentage: 58, total_input_tokens: 12000, total_output_tokens: 1800 },
      cost: { total_cost_usd: 0.42, total_duration_ms: 185000 },
      fast_mode: true,
    };

    it('shows fast mode segment when fast_mode is true', () => {
      const ctx = makeCtx({ input: normalize(fastModeInput), icons: EMOJI_ICONS });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).toContain(`${EMOJI_ICONS.lightning}fast`);
    });

    it('hides fast mode segment when display.fastMode is false', () => {
      const ctx = makeCtx({
        input: normalize(fastModeInput),
        icons: EMOJI_ICONS,
        config: { ...DEFAULT_CONFIG, display: { ...DEFAULT_DISPLAY, fastMode: false } },
      });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).not.toContain(`${EMOJI_ICONS.lightning}fast`);
    });

    it('hides fast mode segment when fast_mode is not enabled', () => {
      const ctx = makeCtx({ icons: EMOJI_ICONS });
      const out = stripAnsi(renderPowerlineLine2(ctx, 'truecolor', null, c));
      expect(out).not.toContain(`${EMOJI_ICONS.lightning}fast`);
    });
  });

  describe('prompt cache segment', () => {
    const NOW = 1792005600;
    const warmPc = {
      warm: true, caching_observed: true, ttl: '1h', expires_at: NOW + 3000,
      misses: 0, miss_recache_tokens: 0, last_miss_at: null, last_miss_cause: null,
      recache_tokens_if_cold: 102957,
    };

    function render(pc: object, overrides: Partial<RenderContext> = {}): string {
      vi.useFakeTimers({ now: NOW * 1000 });
      const input = normalize({
        model: 'Claude Sonnet 4.6',
        session_id: 'test',
        context_window: { used_percentage: 42, remaining_percentage: 58, total_input_tokens: 12000, total_output_tokens: 1800 },
        cost: { total_cost_usd: 0.42, total_duration_ms: 185000 },
        prompt_cache: pc,
      });
      return stripAnsi(renderPowerlineLine2(makeCtx({ input, icons: EMOJI_ICONS, ...overrides }), 'truecolor', null, c));
    }

    afterEach(() => vi.useRealTimers());

    it('is hidden while the cache is warm with plenty of TTL left', () => {
      expect(render(warmPc)).not.toContain(EMOJI_ICONS.cacheCold);
    });

    it('shows the countdown when refreshInterval keeps the line live', () => {
      const config = { ...DEFAULT_CONFIG, refreshInterval: 5, display: { ...DEFAULT_DISPLAY } };
      expect(render({ ...warmPc, expires_at: NOW + 8 * 60 }, { config })).toContain(`${EMOJI_ICONS.cacheCold} 8m · 103k`);
    });

    it('shows the cold segment once the TTL lapsed', () => {
      expect(render({ ...warmPc, warm: false })).toContain(`${EMOJI_ICONS.cacheCold} cold · 103k`);
    });

    it('shows the miss segment right after a miss', () => {
      const pc = {
        ...warmPc, misses: 2, miss_recache_tokens: 202640, last_miss_at: NOW - 30,
        last_miss_cause: { causes: ['model_changed'] },
      };
      expect(render(pc)).toContain('miss ×2 · 203k · model changed');
    });

    it('is hidden when display.promptCache is false', () => {
      const config = { ...DEFAULT_CONFIG, display: { ...DEFAULT_DISPLAY, promptCache: false } };
      expect(render({ ...warmPc, warm: false }, { config })).not.toContain('cold');
    });

    describe('background per state', () => {
      const bg = (rgb: { r: number; g: number; b: number }) => `\x1b[48;2;${rgb.r};${rgb.g};${rgb.b}m`;
      // Only the prompt cache segment renders, so its bg is the only one in the output.
      const onlyCache = Object.fromEntries(Object.keys(DEFAULT_DISPLAY).map(k => [k, k === 'promptCache']));
      const config = { ...DEFAULT_CONFIG, refreshInterval: 5, display: { ...DEFAULT_DISPLAY, ...onlyCache } };

      function raw(pc: object): string {
        vi.useFakeTimers({ now: NOW * 1000 });
        const input = normalize({
          model: 'Claude Sonnet 4.6',
          session_id: 'test',
          context_window: { used_percentage: 42, remaining_percentage: 58, total_input_tokens: 12000, total_output_tokens: 1800 },
          prompt_cache: pc,
        });
        return renderPowerlineLine2(makeCtx({ input, icons: EMOJI_ICONS, config }), 'truecolor', null, c);
      }

      it('uses taskBg for a miss', () => {
        const pc = { ...warmPc, misses: 1, miss_recache_tokens: 99076, last_miss_at: NOW - 30 };
        expect(raw(pc)).toContain(bg(DEFAULT_POWERLINE_PALETTE.taskBg));
      });

      it('uses dirBg when cold', () => {
        expect(raw({ ...warmPc, warm: false })).toContain(bg(DEFAULT_POWERLINE_PALETTE.dirBg));
      });

      it('uses versionBg when expiring', () => {
        expect(raw({ ...warmPc, expires_at: NOW + 300 })).toContain(bg(DEFAULT_POWERLINE_PALETTE.versionBg));
      });
    });
  });
});
