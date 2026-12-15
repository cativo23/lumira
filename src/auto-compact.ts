import { semverCompare } from './utils/semver.js';

/**
 * Tokens Claude Code keeps free below the compaction window. Inferred, not
 * documented: the docs give ~367K for a 400K window and ~967K for 1M, and a
 * 200K window was measured compacting at 166,177 tokens.
 */
export const AUTO_COMPACT_BUFFER_TOKENS = 33_000;
export const AUTO_COMPACT_WARNING_TOKENS = 10_000;
export const AUTO_COMPACT_MIN_PCT_TO_DERIVE = 50;
export const AUTO_COMPACT_MIN_WINDOW_TOKENS = 100_000;
export const CC_USED_PCT_RELATIVE_TO_COMPACT = '2.1.336';

const BAND_START_OFFSET = AUTO_COMPACT_BUFFER_TOKENS + AUTO_COMPACT_WARNING_TOKENS;
const ENV_PATTERN = /^(\d+)([kKmM]?)$/;

function isPositiveFinite(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0;
}

function isValidPct(p: unknown): p is number {
  return typeof p === 'number' && Number.isFinite(p) && p > 0.5 && p <= 100;
}

function reportsPctOfCompactionWindow(version: unknown): boolean {
  return typeof version === 'string'
    && /^\d+\.\d+\.\d+/.test(version)
    && semverCompare(version, CC_USED_PCT_RELATIVE_TO_COMPACT) >= 0;
}

export function parseCompactionWindowEnv(raw: string | undefined, windowSize: number): number | undefined {
  if (raw === undefined) return undefined;
  const m = ENV_PATTERN.exec(raw);
  if (!m) return undefined;
  const unit = m[2].toLowerCase();
  const multiplier = unit === 'k' ? 1_000 : unit === 'm' ? 1_000_000 : 1;
  const tokens = Number(m[1]) * multiplier;
  if (!Number.isSafeInteger(tokens) || tokens < 1) return undefined;
  return Math.min(Math.max(tokens, AUTO_COMPACT_MIN_WINDOW_TOKENS), windowSize);
}

export function compactionWindowInterval(
  totalTokens: number,
  usedPercentage: number,
  windowSize: number,
): { lo: number; hi: number } | undefined {
  if (!isPositiveFinite(totalTokens) || !isValidPct(usedPercentage)) return undefined;
  const lo = Math.min((totalTokens * 100) / (usedPercentage + 0.5), windowSize);
  const hi = Math.min((totalTokens * 100) / (usedPercentage - 0.5), windowSize);
  return { lo, hi };
}

export interface NearAutoCompactInput {
  totalTokens?: number;
  usedPercentage?: unknown;
  windowSize?: unknown;
  version?: unknown;
  env?: string;
}

/** `undefined` means the caller should use the legacy percentage rule. */
export function resolveNearAutoCompact(i: NearAutoCompactInput): boolean | undefined {
  const { totalTokens, usedPercentage, windowSize } = i;
  if (!isPositiveFinite(windowSize) || typeof totalTokens !== 'number' || !Number.isFinite(totalTokens)) {
    return undefined;
  }

  if (reportsPctOfCompactionWindow(i.version) && isValidPct(usedPercentage)) {
    if (usedPercentage < AUTO_COMPACT_MIN_PCT_TO_DERIVE) return false;
    const interval = compactionWindowInterval(totalTokens, usedPercentage, windowSize);
    if (interval) {
      return totalTokens >= interval.lo - BAND_START_OFFSET
        && totalTokens < interval.hi - AUTO_COMPACT_BUFFER_TOKENS;
    }
  }

  const window = parseCompactionWindowEnv(i.env, windowSize);
  if (window === undefined) return undefined;
  return totalTokens >= window - BAND_START_OFFSET
    && totalTokens < window - AUTO_COMPACT_BUFFER_TOKENS;
}
