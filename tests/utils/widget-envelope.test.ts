import { describe, it, expect } from 'vitest';
import { buildWidgetEnvelope } from '../../src/utils/widget-envelope.js';

describe('buildWidgetEnvelope', () => {
  it('exposes the documented v1 contract', () => {
    const json = buildWidgetEnvelope({ platform: 'claude-code', model: 'Opus', cwd: '/w', contextWindow: { used_percentage: 5 }, cost: { total_cost_usd: 1 }, gitBranch: 'main' });
    expect(JSON.parse(json)).toEqual({
      lumira: { version: 1, platform: 'claude-code' },
      model: 'Opus',
      cwd: '/w',
      context_window: { used_percentage: 5 },
      cost: { total_cost_usd: 1 },
      git: { branch: 'main' },
    });
  });

  it('uses null for what the caller does not know', () => {
    const parsed = JSON.parse(buildWidgetEnvelope({ platform: 'claude-code', model: '', cwd: '/w', contextWindow: undefined, cost: undefined, gitBranch: undefined }));
    expect(parsed.context_window).toBeNull();
    expect(parsed.cost).toBeNull();
    expect(parsed.git).toEqual({ branch: null });
  });
});
