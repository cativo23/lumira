import { describe, it, expect } from 'vitest';
import {
  parseCompactionWindowEnv,
  compactionWindowInterval,
  resolveNearAutoCompact,
} from '../src/auto-compact.js';

const NEW = '2.1.336';

describe('parseCompactionWindowEnv', () => {
  it.each([
    ['200000', 1_000_000, 200_000],
    ['200k', 1_000_000, 200_000],
    ['200K', 1_000_000, 200_000],
    ['1M', 1_000_000, 1_000_000],
    ['1m', 1_000_000, 1_000_000],
  ])('should_read_%s_as_a_token_count', (raw, size, expected) => {
    expect(parseCompactionWindowEnv(raw, size)).toBe(expected);
  });

  it.each([
    ['50000', 1_000_000, 100_000],
    ['60', 1_000_000, 100_000],
    ['5M', 1_000_000, 1_000_000],
    ['99999999999', 1_000_000, 1_000_000],
    ['300000', 200_000, 200_000],
  ])('should_clamp_%s_between_100k_and_the_window', (raw, size, expected) => {
    expect(parseCompactionWindowEnv(raw, size)).toBe(expected);
  });

  it.each(['abc', '0', '-5', '1e6', '0x10', '', ' ', '1.5M', '0k'])(
    'should_ignore_garbage_%j',
    (raw) => {
      expect(parseCompactionWindowEnv(raw, 1_000_000)).toBeUndefined();
    },
  );

  it('should_ignore_an_unset_variable', () => {
    expect(parseCompactionWindowEnv(undefined, 1_000_000)).toBeUndefined();
  });
});

describe('compactionWindowInterval', () => {
  it('should_bound_the_window_by_the_rounding_of_used_percentage', () => {
    const r = compactionWindowInterval(460_000, 92, 1_000_000);
    expect(r?.lo).toBeCloseTo(497_297, 0);
    expect(r?.hi).toBeCloseTo(502_732, 0);
  });

  it('should_cap_the_upper_bound_at_the_context_window', () => {
    expect(compactionWindowInterval(160_000, 80, 200_000)?.hi).toBe(200_000);
  });

  it.each([0, -1, 101, 150, NaN, Infinity])('should_reject_used_percentage_%s', (p) => {
    expect(compactionWindowInterval(100_000, p, 1_000_000)).toBeUndefined();
  });

  it('should_reject_a_non_positive_total', () => {
    expect(compactionWindowInterval(0, 60, 1_000_000)).toBeUndefined();
  });
});

describe('resolveNearAutoCompact on a CC >= 2.1.336 payload', () => {
  const at = (totalTokens: number, usedPercentage: number, windowSize = 1_000_000) =>
    resolveNearAutoCompact({ totalTokens, usedPercentage, windowSize, version: NEW });

  it('should_light_in_the_band_before_a_200k_window_compacts', () => {
    expect(at(160_000, 80, 200_000)).toBe(true);
  });

  it('should_stay_off_past_the_trigger_on_a_200k_window', () => {
    expect(at(170_000, 85, 200_000)).toBe(false);
  });

  it('should_light_before_a_400k_window_compacts', () => {
    expect(at(360_000, 90)).toBe(true);
  });

  it('should_light_before_the_users_real_500k_window_compacts', () => {
    expect(at(460_000, 92)).toBe(true);
  });

  it('should_light_at_the_lower_edge_of_a_500k_band', () => {
    expect(at(455_000, 91)).toBe(true);
  });

  it('should_stay_off_just_below_a_500k_band', () => {
    expect(at(450_000, 90)).toBe(false);
  });

  it('should_stay_off_past_a_500k_trigger', () => {
    expect(at(470_000, 94)).toBe(false);
  });

  it('should_light_before_a_full_1m_window_compacts', () => {
    expect(at(960_000, 96)).toBe(true);
  });

  it('should_stay_off_past_the_1m_trigger', () => {
    expect(at(970_000, 97)).toBe(false);
  });

  it('should_stay_off_on_the_live_capture_at_31_percent', () => {
    expect(at(154_029, 31)).toBe(false);
  });

  it('should_prefer_the_derived_window_over_the_env_var', () => {
    expect(
      resolveNearAutoCompact({
        totalTokens: 460_000, usedPercentage: 92, windowSize: 1_000_000, version: NEW, env: '200000',
      }),
    ).toBe(true);
  });

  it.each([null, NaN, 150, -1, 0])('should_not_derive_from_used_percentage_%s', (p) => {
    expect(
      resolveNearAutoCompact({ totalTokens: 460_000, usedPercentage: p, windowSize: 1_000_000, version: NEW }),
    ).toBeUndefined();
  });

  it('should_fall_back_to_the_env_var_when_used_percentage_is_unusable', () => {
    expect(
      resolveNearAutoCompact({
        totalTokens: 160_000, usedPercentage: null, windowSize: 1_000_000, version: NEW, env: '200000',
      }),
    ).toBe(true);
  });
});

describe('resolveNearAutoCompact on older or unknown versions', () => {
  it('should_defer_to_the_legacy_rule_on_2_1_335_without_env', () => {
    expect(
      resolveNearAutoCompact({ totalTokens: 460_000, usedPercentage: 92, windowSize: 1_000_000, version: '2.1.335' }),
    ).toBeUndefined();
  });

  it.each([undefined, 'dev', '2.1', '0.14.3', 2, null])(
    'should_treat_version_%j_as_older_without_throwing',
    (version) => {
      expect(
        resolveNearAutoCompact({ totalTokens: 460_000, usedPercentage: 92, windowSize: 1_000_000, version }),
      ).toBeUndefined();
    },
  );

  it('should_read_the_env_var_as_tokens_on_an_old_version', () => {
    expect(
      resolveNearAutoCompact({
        totalTokens: 160_000, usedPercentage: 80, windowSize: 1_000_000, version: '2.1.330', env: '200000',
      }),
    ).toBe(true);
  });

  it('should_accept_a_suffixed_env_var_on_an_old_version', () => {
    expect(
      resolveNearAutoCompact({
        totalTokens: 160_000, usedPercentage: 80, windowSize: 1_000_000, version: '2.1.330', env: '200k',
      }),
    ).toBe(true);
  });
});

describe('resolveNearAutoCompact input guards', () => {
  it.each([0, NaN, '1000000', undefined, -5])('should_defer_on_window_size_%j', (windowSize) => {
    expect(
      resolveNearAutoCompact({ totalTokens: 460_000, usedPercentage: 92, windowSize, version: NEW }),
    ).toBeUndefined();
  });

  it('should_defer_when_there_are_no_token_counts', () => {
    expect(
      resolveNearAutoCompact({ usedPercentage: 92, windowSize: 1_000_000, version: NEW }),
    ).toBeUndefined();
  });
});
