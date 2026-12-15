import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { getTokenSpeed } from '../../src/parsers/token-speed.js';

describe('getTokenSpeed', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lumira-speed-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it('returns null on first call', () => {
    expect(getTokenSpeed({ used_percentage: 50, remaining_percentage: 50, current_usage: { output_tokens: 1000 } }, dir)).toBeNull();
  });
  it('returns null when output_tokens missing', () => {
    expect(getTokenSpeed({ used_percentage: 50, remaining_percentage: 50 } as never, dir)).toBeNull();
  });
  it('calculates speed from two calls', () => {
    vi.useFakeTimers();
    try {
      const ctx1 = { used_percentage: 50, remaining_percentage: 50, current_usage: { output_tokens: 1000 } };
      const ctx2 = { used_percentage: 50, remaining_percentage: 50, current_usage: { output_tokens: 2000 } };
      getTokenSpeed(ctx1, dir);
      // Advance time by 1 second so deltaMs > 0 and the speed calculation fires
      vi.advanceTimersByTime(1000);
      const speed = getTokenSpeed(ctx2, dir);
      expect(speed).not.toBeNull();
      expect(speed).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns null for NaN output_tokens', () => {
    expect(getTokenSpeed({ used_percentage: 50, remaining_percentage: 50, current_usage: { output_tokens: NaN } }, dir)).toBeNull();
  });

  it('returns null for Infinity output_tokens', () => {
    expect(getTokenSpeed({ used_percentage: 50, remaining_percentage: 50, current_usage: { output_tokens: Infinity } }, dir)).toBeNull();
  });

  it('returns null when tokens decrease (session reset)', () => {
    const ctx1 = { used_percentage: 50, remaining_percentage: 50, current_usage: { output_tokens: 5000 } };
    const ctx2 = { used_percentage: 50, remaining_percentage: 50, current_usage: { output_tokens: 1000 } };
    getTokenSpeed(ctx1, dir);
    // Tokens went backward — should return null, not negative speed
    expect(getTokenSpeed(ctx2, dir)).toBeNull();
  });
  it('keeps the speed state per session so interleaved sessions do not clobber each other', () => {
    vi.useFakeTimers();
    try {
      const at = (n: number) => ({ used_percentage: 50, remaining_percentage: 50, current_usage: { output_tokens: n } });
      getTokenSpeed(at(1000), dir, 'session-a');
      getTokenSpeed(at(9000), dir, 'session-b');
      vi.advanceTimersByTime(1000);
      expect(getTokenSpeed(at(2000), dir, 'session-a')).toBe(1000);
      expect(getTokenSpeed(at(9500), dir, 'session-b')).toBe(500);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never builds a cache path from the raw session id', () => {
    const ctx = { used_percentage: 50, remaining_percentage: 50, current_usage: { output_tokens: 1 } };
    getTokenSpeed(ctx, dir, '../../etc/passwd');
    const files = readdirSync(join(dir, readdirSync(dir).find(d => d.startsWith('lumira-'))!));
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^speed-[0-9a-f]{16}\.json$/);
  });
});
