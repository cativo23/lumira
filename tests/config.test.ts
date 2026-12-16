import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync, statSync, symlinkSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadConfig, mergeCliFlags, _resetMigrationFlags, saveConfig } from '../src/config.js';
import { DEFAULT_CONFIG } from '../src/types.js';

describe('loadConfig', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'cc-cfg-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it('returns defaults when no config', () => { expect(loadConfig(join(dir, 'nope'))).toEqual(DEFAULT_CONFIG); });

  it('returns defaults when config.json contains JSON null', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), 'null');
    expect(loadConfig(dir)).toEqual(DEFAULT_CONFIG);
  });

  it('returns defaults when config.json contains a JSON array', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '[1,2,3]');
    expect(loadConfig(dir)).toEqual(DEFAULT_CONFIG);
  });

  it('returns defaults when config.json contains a JSON scalar (number)', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '42');
    expect(loadConfig(dir)).toEqual(DEFAULT_CONFIG);
  });
  it('merges partial config', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"layout":"singleline","display":{"model":false}}');
    const c = loadConfig(dir);
    expect(c.layout).toBe('singleline');
    expect(c.display.model).toBe(false);
    expect(c.display.branch).toBe(true);
  });

  it('preset balanced disables burnRate, duration, etc.', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"preset":"balanced"}');
    const c = loadConfig(dir);
    expect(c.preset).toBe('balanced');
    expect(c.layout).toBe('auto');
    expect(c.display.burnRate).toBe(false);
    expect(c.display.duration).toBe(false);
    expect(c.display.version).toBe(false);
    // core toggles stay on
    expect(c.display.model).toBe(true);
    expect(c.display.cost).toBe(true);
    expect(c.display.contextBar).toBe(true);
    // apiLatency stays on so balanced users see the v1.4.0 widget out of the box
    expect(c.display.apiLatency).toBe(true);
    // addedDirs and worktreeBreadcrumb default ON in balanced (data-gated, no clutter)
    expect(c.display.addedDirs).toBe(true);
    expect(c.display.worktreeBreadcrumb).toBe(true);
  });

  it('preset minimal disables most toggles', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"preset":"minimal"}');
    const c = loadConfig(dir);
    expect(c.preset).toBe('minimal');
    expect(c.layout).toBe('singleline');
    expect(c.display.tokens).toBe(false);
    expect(c.display.tools).toBe(false);
    expect(c.display.todos).toBe(false);
    // essentials stay on
    expect(c.display.model).toBe(true);
    expect(c.display.branch).toBe(true);
    expect(c.display.cost).toBe(true);
    // apiLatency is off in minimal — renderMinimal does not surface line2
    // widgets, so the toggle matches the dead-toggle convention used by
    // burnRate/rateLimits/paceDelta/etc. above.
    expect(c.display.apiLatency).toBe(false);
    // addedDirs and worktreeBreadcrumb are OFF in minimal (too noisy for single-line)
    expect(c.display.addedDirs).toBe(false);
    expect(c.display.worktreeBreadcrumb).toBe(false);
  });

  it('user display overrides win over preset', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"preset":"minimal","display":{"tokens":true}}');
    const c = loadConfig(dir);
    expect(c.preset).toBe('minimal');
    // preset says false, user says true → user wins
    expect(c.display.tokens).toBe(true);
  });

  it('preset full keeps all toggles on', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"preset":"full"}');
    const c = loadConfig(dir);
    expect(c.preset).toBe('full');
    expect(c.layout).toBe('multiline');
    expect(c.display.burnRate).toBe(true);
    expect(c.display.version).toBe(true);
    // apiLatency is the v1.4.0 headline widget — on by default in full.
    expect(c.display.apiLatency).toBe(true);
    // addedDirs and worktreeBreadcrumb are ON in full (data-gated, no clutter when data absent)
    expect(c.display.addedDirs).toBe(true);
    expect(c.display.worktreeBreadcrumb).toBe(true);
  });
  it('ignores invalid preset', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"preset":"fancy"}');
    expect(loadConfig(dir).preset).toBeUndefined();
  });
  it('parses theme string', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"theme":"catppuccin"}');
    expect(loadConfig(dir).theme).toBe('catppuccin');
  });
  it('parses valid icons value', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"icons":"emoji"}');
    expect(loadConfig(dir).icons).toBe('emoji');
  });
  it('ignores invalid icons value', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"icons":"sparkles"}');
    expect(loadConfig(dir).icons).toBeUndefined();
  });
  it('includes contextTokens in display defaults', () => {
    expect(loadConfig(join(dir, 'nope')).display.contextTokens).toBe(true);
  });

  it('parses style: "powerline"', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"style":"powerline"}');
    expect(loadConfig(dir).style).toBe('powerline');
  });
  it('parses style: "classic"', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"style":"classic"}');
    expect(loadConfig(dir).style).toBe('classic');
  });
  it('ignores invalid style value', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"style":"bogus"}');
    expect(loadConfig(dir).style).toBeUndefined();
  });
  it('parses powerline.style', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"powerline":{"style":"flame"}}');
    expect(loadConfig(dir).powerline?.style).toBe('flame');
  });
  it('ignores invalid powerline.style value', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"powerline":{"style":"bogus"}}');
    expect(loadConfig(dir).powerline).toBeUndefined();
  });
  it('ignores malformed powerline (string instead of object)', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"powerline":"arrow"}');
    expect(loadConfig(dir).powerline).toBeUndefined();
  });
  it('accepts all 8 valid powerline styles', () => {
    mkdirSync(dir, { recursive: true });
    for (const s of ['arrow', 'flame', 'slant', 'round', 'diamond', 'compatible', 'plain', 'auto']) {
      writeFileSync(join(dir, 'config.json'), `{"powerline":{"style":"${s}"}}`);
      expect(loadConfig(dir).powerline?.style).toBe(s);
    }
  });
  it('parses line1Align: "packed"', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"line1Align":"packed"}');
    expect(loadConfig(dir).line1Align).toBe('packed');
  });
  it('parses line1Align: "justified"', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"line1Align":"justified"}');
    expect(loadConfig(dir).line1Align).toBe('justified');
  });
  it('falls back to justified on an invalid line1Align value', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"line1Align":"bogus"}');
    expect(loadConfig(dir).line1Align).toBe('justified');
  });
  it('defaults line1Align to justified when omitted', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"style":"classic"}');
    expect(loadConfig(dir).line1Align).toBe('justified');
  });

  describe('refreshInterval', () => {
    it('parses a valid positive integer', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), '{"refreshInterval":5}');
      expect(loadConfig(dir).refreshInterval).toBe(5);
    });
    it('clamps values below CC\'s documented minimum of 1 up to 1', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), '{"refreshInterval":0}');
      expect(loadConfig(dir).refreshInterval).toBe(1);
    });
    it('clamps negative values up to 1', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), '{"refreshInterval":-5}');
      expect(loadConfig(dir).refreshInterval).toBe(1);
    });
    it('truncates a non-integer value', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), '{"refreshInterval":2.9}');
      expect(loadConfig(dir).refreshInterval).toBe(2);
    });
    it('ignores a non-numeric value (stays undefined) and warns once to stderr', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), '{"refreshInterval":"5"}');
      const spy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
      expect(loadConfig(dir).refreshInterval).toBeUndefined();
      expect(spy).toHaveBeenCalledWith(expect.stringContaining('refreshInterval'));
      spy.mockRestore();
    });
    it('defaults to undefined when omitted', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), '{"style":"classic"}');
      expect(loadConfig(dir).refreshInterval).toBeUndefined();
    });
  });

  describe('context bar thresholds', () => {
    beforeEach(() => { _resetMigrationFlags(); });

    it('defaults to 65/78 when omitted (issue #138: lowered to fire before auto-compact)', () => {
      expect(loadConfig(join(dir, 'nope')).display.contextWarningThreshold).toBe(65);
      expect(loadConfig(join(dir, 'nope')).display.contextCriticalThreshold).toBe(78);
    });

    it('accepts valid user values', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), '{"display":{"contextWarningThreshold":60,"contextCriticalThreshold":80}}');
      const c = loadConfig(dir);
      expect(c.display.contextWarningThreshold).toBe(60);
      expect(c.display.contextCriticalThreshold).toBe(80);
    });

    it('clamps values above 100 to 100', () => {
      mkdirSync(dir, { recursive: true });
      // 150 → 100, 50 → 50, but 100 >= 50 means inverted → falls back to defaults
      writeFileSync(join(dir, 'config.json'), '{"display":{"contextWarningThreshold":50,"contextCriticalThreshold":150}}');
      const c = loadConfig(dir);
      expect(c.display.contextWarningThreshold).toBe(50);
      expect(c.display.contextCriticalThreshold).toBe(100);
    });

    it('clamps negative values to 0', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), '{"display":{"contextWarningThreshold":-10,"contextCriticalThreshold":50}}');
      const c = loadConfig(dir);
      expect(c.display.contextWarningThreshold).toBe(0);
      expect(c.display.contextCriticalThreshold).toBe(50);
    });

    it('falls back to defaults when warning >= critical (inverted)', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), '{"display":{"contextWarningThreshold":90,"contextCriticalThreshold":50}}');
      const errSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
      const c = loadConfig(dir);
      expect(c.display.contextWarningThreshold).toBe(65);
      expect(c.display.contextCriticalThreshold).toBe(78);
      expect(errSpy).toHaveBeenCalledWith(expect.stringContaining('thresholds invalid'));
      errSpy.mockRestore();
    });

    it('emits the inversion warn only once per process', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), '{"display":{"contextWarningThreshold":90,"contextCriticalThreshold":50}}');
      const errSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
      loadConfig(dir);
      loadConfig(dir);
      loadConfig(dir);
      expect(errSpy.mock.calls.filter(c => String(c[0]).includes('thresholds invalid')).length).toBe(1);
      errSpy.mockRestore();
    });

    it('preserves defaults when only one value is supplied and the pair is valid', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), '{"display":{"contextWarningThreshold":60}}');
      const c = loadConfig(dir);
      expect(c.display.contextWarningThreshold).toBe(60);
      expect(c.display.contextCriticalThreshold).toBe(78);
    });
  });

  // Issue #143 phase 1 — Custom Command widget config schema. Validates
  // user-supplied commands at load time, drops invalid entries silently
  // (same pattern as other config sections), clamps numeric fields, and
  // gates the whole feature behind `enabled: false` by default.
  describe('customCommands', () => {
    it('defaults to { enabled: false, commands: [] } when omitted', () => {
      expect(loadConfig(join(dir, 'nope')).customCommands).toEqual({ enabled: false, commands: [] });
    });

    it('parses a fully-specified command with all defaults applied to omitted fields', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: {
          enabled: true,
          commands: [
            { id: 'k8s', command: ['kubectl', 'config', 'current-context'], line: 2 },
          ],
        },
      }));
      const c = loadConfig(dir);
      expect(c.customCommands.enabled).toBe(true);
      expect(c.customCommands.commands).toHaveLength(1);
      const cmd = c.customCommands.commands[0];
      expect(cmd.id).toBe('k8s');
      expect(cmd.command).toEqual(['kubectl', 'config', 'current-context']);
      expect(cmd.line).toBe(2);
      // Defaults
      expect(cmd.refreshMs).toBe(5000);
      expect(cmd.timeoutMs).toBe(1500);
      expect(cmd.maxBytes).toBe(256);
      expect(cmd.onError).toBe('hide');
      expect(cmd.onTimeout).toBe('stale');
      expect(cmd.ansi).toBe(false);
      expect(cmd.label).toBeUndefined();
      expect(cmd.env).toBeUndefined();
      expect(cmd.cwd).toBeUndefined();
      expect(cmd.color).toBeUndefined();
    });

    it('clamps timeoutMs above 2000 to 2000', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 1, timeoutMs: 5000 }] },
      }));
      expect(loadConfig(dir).customCommands.commands[0].timeoutMs).toBe(2000);
    });

    it('clamps maxBytes above 4096 to 4096', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 1, maxBytes: 100000 }] },
      }));
      expect(loadConfig(dir).customCommands.commands[0].maxBytes).toBe(4096);
    });

    it('clamps refreshMs below 500 to 500', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 1, refreshMs: 100 }] },
      }));
      expect(loadConfig(dir).customCommands.commands[0].refreshMs).toBe(500);
    });

    it('truncates env to 32 entries', () => {
      mkdirSync(dir, { recursive: true });
      const env: Record<string, string> = {};
      for (let i = 0; i < 50; i++) env[`KEY_${i}`] = `v${i}`;
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 1, env }] },
      }));
      const cmd = loadConfig(dir).customCommands.commands[0];
      expect(Object.keys(cmd.env ?? {}).length).toBe(32);
    });

    it('sanitizes a label containing a newline (would otherwise break the statusline)', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 1, label: 'a\nb' }] },
      }));
      expect(loadConfig(dir).customCommands.commands[0].label).toBe('a b');
    });

    it('strips ANSI escapes embedded in a label', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 1, label: '\x1b[31mred\x1b[0m' }] },
      }));
      expect(loadConfig(dir).customCommands.commands[0].label).toBe('red');
    });

    it.each([['label'], ['description']])('strips a nested escape and control chars from %s', (field) => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 1, [field]: 'x\x1b[2\x1b[0mJ\x07y' }] },
      }));
      const cmd = loadConfig(dir).customCommands.commands[0] as unknown as Record<string, unknown>;
      expect(cmd[field]).toBe('xy');
    });

    it('strips a nested escape and control chars from a valueMap tier icon', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 1, valueMap: [{ icon: 'x\x1b[2\x1b[0mJ\x07y' }] }] },
      }));
      const tier = loadConfig(dir).customCommands.commands[0].valueMap?.[0];
      expect(tier?.icon).toBe('xy');
    });

    it('does not keep whitespace that only separated a removed escape from the text', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 1, label: '★ \x1b[0m' }] },
      }));
      expect(loadConfig(dir).customCommands.commands[0].label).toBe('★');
    });

    it('does not scan an enormous label for escapes before cutting it down', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 1, label: '\x1b]'.repeat(40_000) }] },
      }));
      const t0 = performance.now();
      loadConfig(dir);
      expect(performance.now() - t0).toBeLessThan(1000);
    });

    it('truncates a label longer than 24 chars', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 1, label: 'x'.repeat(50) }] },
      }));
      expect(loadConfig(dir).customCommands.commands[0].label).toBe('x'.repeat(24));
    });

    it('omits label entirely when it sanitizes down to an empty string', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 1, label: '\n\n' }] },
      }));
      expect(loadConfig(dir).customCommands.commands[0].label).toBeUndefined();
    });

    it('drops command with empty command array', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'a', command: [], line: 1 }] },
      }));
      expect(loadConfig(dir).customCommands.commands).toEqual([]);
    });

    describe('description', () => {
      function widgetWith(extra: Record<string, unknown>) {
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'config.json'), JSON.stringify({
          customCommands: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 1, ...extra }] },
        }));
        return loadConfig(dir).customCommands.commands[0];
      }

      it('parses a plain description', () => {
        expect(widgetWith({ description: 'CPU temp, green/yellow/red' }).description).toBe('CPU temp, green/yellow/red');
      });

      it('sanitizes newlines and truncates past 120 chars', () => {
        expect(widgetWith({ description: 'a\nb' }).description).toBe('a b');
        expect(widgetWith({ description: 'x'.repeat(200) }).description).toBe('x'.repeat(120));
      });

      it('omits the field when absent or non-string', () => {
        expect(widgetWith({}).description).toBeUndefined();
        expect(widgetWith({ description: 42 }).description).toBeUndefined();
      });
    });

    // Custom widgets: value→icon/color tiers. See CustomCommandValueTier in
    // types.ts and value-map.ts for the render-time matching this feeds.
    describe('valueMap', () => {
      function widgetWith(extra: Record<string, unknown>) {
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'config.json'), JSON.stringify({
          customCommands: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 1, ...extra }] },
        }));
        return loadConfig(dir).customCommands.commands[0];
      }

      it('omits the field when absent', () => {
        expect(widgetWith({}).valueMap).toBeUndefined();
      });

      it('omits the field when not an array', () => {
        expect(widgetWith({ valueMap: 'nope' }).valueMap).toBeUndefined();
      });

      it('omits the field when the array is empty', () => {
        expect(widgetWith({ valueMap: [] }).valueMap).toBeUndefined();
      });

      it('parses a well-formed ladder, sorted ascending, catch-all last', () => {
        const cmd = widgetWith({
          valueMap: [
            { icon: '🔴', color: 'red' },
            { lt: 60, icon: '🟢' },
            { lt: 80, icon: '🟡', color: 'yellow' },
          ],
        });
        expect(cmd.valueMap).toEqual([
          { lt: 60, icon: '🟢' },
          { lt: 80, icon: '🟡', color: 'yellow' },
          { icon: '🔴', color: 'red' },
        ]);
      });

      it('discards a non-object element', () => {
        const cmd = widgetWith({ valueMap: [42, { lt: 60, icon: '🟢' }] });
        expect(cmd.valueMap).toEqual([{ lt: 60, icon: '🟢' }]);
      });

      it('discards an element whose lt is not finite', () => {
        const cmd = widgetWith({
          valueMap: [{ lt: 'high', icon: '🔴' }, { lt: 60, icon: '🟢' }],
        });
        expect(cmd.valueMap).toEqual([{ lt: 60, icon: '🟢' }]);
      });

      it('ignores a non-string icon but keeps the tier if color is present', () => {
        const cmd = widgetWith({ valueMap: [{ lt: 60, icon: 42, color: 'green' }] });
        expect(cmd.valueMap).toEqual([{ lt: 60, color: 'green' }]);
      });

      it('sanitizes and caps icon to 16 chars', () => {
        const cmd = widgetWith({ valueMap: [{ lt: 60, icon: 'a\nb' }, { icon: 'x'.repeat(30) }] });
        expect(cmd.valueMap).toEqual([{ lt: 60, icon: 'a b' }, { icon: 'x'.repeat(16) }]);
      });

      it('ignores a color outside the allowed set', () => {
        const cmd = widgetWith({ valueMap: [{ lt: 60, icon: '🟢', color: 'purple' }] });
        expect(cmd.valueMap).toEqual([{ lt: 60, icon: '🟢' }]);
      });

      it('discards a tier with neither icon nor color', () => {
        const cmd = widgetWith({ valueMap: [{ lt: 60 }, { lt: 80, icon: '🟡' }] });
        expect(cmd.valueMap).toEqual([{ lt: 80, icon: '🟡' }]);
      });

      it('omits the field entirely when every tier is discarded', () => {
        expect(widgetWith({ valueMap: [{ lt: 60 }, { lt: 'nope', icon: '🟢' }] }).valueMap).toBeUndefined();
      });

      it('truncates to 12 tiers after sorting', () => {
        const tiers = Array.from({ length: 20 }, (_, i) => ({ lt: 20 - i, icon: '🟢' }));
        const cmd = widgetWith({ valueMap: tiers });
        expect(cmd.valueMap).toHaveLength(12);
        // Ascending by lt means the 12 SMALLEST lt values survive (1..12),
        // not the first 12 in input order (20..9) — truncation happens
        // after sorting, not before.
        expect(cmd.valueMap?.map(t => t.lt)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
      });

      it('preserves the catch-all tier when truncating 12+ bounded tiers, instead of silently dropping it', () => {
        // Regression: sorting puts the catch-all (no `lt`) last, so a naive
        // slice(0, 12) after sorting discards it whenever there are >=12
        // bounded tiers — the widget would then render bare text for any
        // value above the highest lt, with zero diagnostic.
        const bounded = Array.from({ length: 15 }, (_, i) => ({ lt: i + 1, icon: '🟢' }));
        const cmd = widgetWith({ valueMap: [...bounded, { icon: '🔴', color: 'red' }] });
        expect(cmd.valueMap).toHaveLength(12);
        expect(cmd.valueMap?.at(-1)).toEqual({ icon: '🔴', color: 'red' });
        // The 11 smallest lt values survive alongside the catch-all, not the
        // 12 smallest — the catch-all takes a guaranteed slot.
        expect(cmd.valueMap?.slice(0, 11).map(t => t.lt)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
      });

      it('keeps only the first catch-all when the user supplies more than one', () => {
        const cmd = widgetWith({
          valueMap: [{ icon: '🔴', color: 'red' }, { icon: '⚫', color: 'dim' }],
        });
        expect(cmd.valueMap).toEqual([{ icon: '🔴', color: 'red' }]);
      });

      it('keeps only the first tier when lt is duplicated', () => {
        const cmd = widgetWith({
          valueMap: [{ lt: 60, icon: '🟢' }, { lt: 60, icon: '🟡' }],
        });
        expect(cmd.valueMap).toEqual([{ lt: 60, icon: '🟢' }]);
      });
    });

    it('allows command: ["sh", "-c", "ls"] (we do not ban shell wrappers)', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'shellish', command: ['sh', '-c', 'ls'], line: 1 }] },
      }));
      const cmds = loadConfig(dir).customCommands.commands;
      expect(cmds).toHaveLength(1);
      expect(cmds[0].command).toEqual(['sh', '-c', 'ls']);
    });

    it('rejects command as a single string (must be array)', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'a', command: 'ls', line: 1 }] },
      }));
      expect(loadConfig(dir).customCommands.commands).toEqual([]);
    });

    it('drops duplicate id (second wins-policy = keep first, drop later duplicates)', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [
          { id: 'dup', command: ['echo', 'one'], line: 1 },
          { id: 'dup', command: ['echo', 'two'], line: 2 },
        ] },
      }));
      const cmds = loadConfig(dir).customCommands.commands;
      expect(cmds).toHaveLength(1);
      expect(cmds[0].command).toEqual(['echo', 'one']);
    });

    it('accepts enabled: true with empty commands array', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [] },
      }));
      expect(loadConfig(dir).customCommands).toEqual({ enabled: true, commands: [] });
    });

    it('defaults enabled to false when omitted', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { commands: [{ id: 'a', command: ['echo'], line: 1 }] },
      }));
      expect(loadConfig(dir).customCommands.enabled).toBe(false);
    });

    it('falls back to onError default ("hide") when value is invalid', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 1, onError: 'explode' }] },
      }));
      expect(loadConfig(dir).customCommands.commands[0].onError).toBe('hide');
    });

    it('drops command with invalid line value (e.g. 5)', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 5 }] },
      }));
      expect(loadConfig(dir).customCommands.commands).toEqual([]);
    });

    it('drops command with non-numeric line value', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 'a' }] },
      }));
      expect(loadConfig(dir).customCommands.commands).toEqual([]);
    });

    // I5: cwd must be absolute. Relative paths like '../../etc' would silently
    // escape the renderer's cwd to attacker-controlled locations.
    it('drops cwd when not an absolute path (relative paths rejected)', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'rel', command: ['echo'], line: 1, cwd: '../../etc' }] },
      }));
      expect(loadConfig(dir).customCommands.commands[0].cwd).toBeUndefined();
    });

    it('accepts cwd when absolute', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'abs', command: ['echo'], line: 1, cwd: '/tmp' }] },
      }));
      expect(loadConfig(dir).customCommands.commands[0].cwd).toBe('/tmp');
    });

    // I6: refreshMs has an upper bound now (24h). Larger values clamp.
    it('clamps refreshMs above 86_400_000 (24h) down to 86_400_000', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 1, refreshMs: 100_000_000 }] },
      }));
      expect(loadConfig(dir).customCommands.commands[0].refreshMs).toBe(86_400_000);
    });

    // I7: reject ids containing path separators (slash/backslash).
    it('drops command with id containing slash', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'bad/id', command: ['echo'], line: 1 }] },
      }));
      expect(loadConfig(dir).customCommands.commands).toEqual([]);
    });

    it('drops command with id containing backslash', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'bad\\id', command: ['echo'], line: 1 }] },
      }));
      expect(loadConfig(dir).customCommands.commands).toEqual([]);
    });

    // I7: reject reserved Object.prototype-shadowing ids.
    it('drops command with id === "__proto__" (prototype pollution guard)', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: '__proto__', command: ['echo'], line: 1 }] },
      }));
      expect(loadConfig(dir).customCommands.commands).toEqual([]);
    });

    it('drops command with id === "constructor"', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'constructor', command: ['echo'], line: 1 }] },
      }));
      expect(loadConfig(dir).customCommands.commands).toEqual([]);
    });

    // I8: cast-after-guard means malformed (non-string) onError doesn't sneak
    // through. The guard now also rejects non-string values cleanly.
    it('falls back to onError default when value is not a string', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 1, onError: 42 }] },
      }));
      expect(loadConfig(dir).customCommands.commands[0].onError).toBe('hide');
    });
  });

  // Rebrand: 'customWidgets' is the name documented from here on, but
  // 'customCommands' must keep working forever (README's "additive changes
  // only" schema-stability promise) — see resolveWidgetsKey in config.ts.
  describe('customWidgets alias', () => {
    it('reads from customWidgets when only that key is present', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customWidgets: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 1 }] },
      }));
      expect(loadConfig(dir).customCommands).toEqual({
        enabled: true,
        commands: [expect.objectContaining({ id: 'a' })],
      });
    });

    it('reads from customCommands when only that key is present (unchanged legacy behavior)', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customCommands: { enabled: true, commands: [{ id: 'a', command: ['echo'], line: 1 }] },
      }));
      expect(loadConfig(dir).customCommands.commands).toHaveLength(1);
    });

    it('customWidgets wins entirely over customCommands when both are present — no merge', () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customWidgets: { enabled: true, commands: [{ id: 'new', command: ['echo'], line: 1 }] },
        customCommands: { enabled: true, commands: [{ id: 'old', command: ['echo'], line: 1 }] },
      }));
      const cmds = loadConfig(dir).customCommands.commands;
      expect(cmds.map(c => c.id)).toEqual(['new']);
    });

    it('an empty-but-valid customWidgets object wins even over a populated customCommands', () => {
      // Fixes the semantics, not just the happy path: "is a widgets block
      // present" means "is it an object", not "is it truthy" — this is the
      // test that would catch a `raw.customWidgets ?? raw.customCommands`
      // regression, which would incorrectly fall through here.
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify({
        customWidgets: {},
        customCommands: { enabled: true, commands: [{ id: 'old', command: ['echo'], line: 1 }] },
      }));
      expect(loadConfig(dir).customCommands).toEqual({ enabled: false, commands: [] });
    });

    it.each([null, [], 'garbage', 42])(
      'falls back to customCommands when customWidgets is %p (not an object)',
      (bogus) => {
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'config.json'), JSON.stringify({
          customWidgets: bogus,
          customCommands: { enabled: true, commands: [{ id: 'old', command: ['echo'], line: 1 }] },
        }));
        expect(loadConfig(dir).customCommands.commands.map(c => c.id)).toEqual(['old']);
      },
    );

    it('defaults to disabled when neither key is present', () => {
      expect(loadConfig(join(dir, 'nope')).customCommands).toEqual({ enabled: false, commands: [] });
    });
  });
});

describe('explicit layout vs preset', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'cc-cfg-layout-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });
  const write = (cfg: unknown) => writeFileSync(join(dir, 'config.json'), JSON.stringify(cfg));

  it('keeps an explicit layout when a preset is also set', () => {
    write({ preset: 'minimal', layout: 'multiline' });
    const c = loadConfig(dir);
    expect(c.preset).toBe('minimal');
    expect(c.layout).toBe('multiline');
  });
  it('still applies the preset display toggles under an explicit layout', () => {
    write({ preset: 'minimal', layout: 'multiline' });
    expect(loadConfig(dir).display.tools).toBe(false);
  });
  it('uses the preset layout when layout is absent', () => {
    write({ preset: 'minimal' });
    expect(loadConfig(dir).layout).toBe('singleline');
  });
  it('uses the preset layout when the explicit layout is invalid', () => {
    write({ preset: 'minimal', layout: 'sideways' });
    expect(loadConfig(dir).layout).toBe('singleline');
  });
});

describe('mergeCliFlags', () => {
  it('--minimal sets preset and layout', () => {
    const r = mergeCliFlags(DEFAULT_CONFIG, ['node', 'i', '--minimal']);
    expect(r.preset).toBe('minimal');
    expect(r.layout).toBe('singleline');
  });
  it('--balanced sets preset and layout=auto', () => {
    const r = mergeCliFlags(DEFAULT_CONFIG, ['node', 'i', '--balanced']);
    expect(r.preset).toBe('balanced');
    expect(r.layout).toBe('auto');
  });
  it('--full sets preset and layout=multiline', () => {
    const r = mergeCliFlags(DEFAULT_CONFIG, ['node', 'i', '--full']);
    expect(r.preset).toBe('full');
    expect(r.layout).toBe('multiline');
  });
  it('gsd is on by default (self-gates to nothing when no GSD is present, mirroring GSD itself)', () => {
    expect(DEFAULT_CONFIG.gsd).toBe(true);
  });
  it('--gsd enables gsd from a disabled config', () => {
    expect(mergeCliFlags({ ...DEFAULT_CONFIG, gsd: false }, ['node', 'i', '--gsd']).gsd).toBe(true);
  });
  it('no flags = unchanged', () => { expect(mergeCliFlags(DEFAULT_CONFIG, ['node', 'i'])).toEqual(DEFAULT_CONFIG); });
  it('--preset=balanced drives layout', () => {
    const r = mergeCliFlags(DEFAULT_CONFIG, ['node', 'i', '--preset=balanced']);
    expect(r.preset).toBe('balanced');
    expect(r.layout).toBe('auto');
  });
  it('--preset=minimal drives layout', () => {
    const r = mergeCliFlags(DEFAULT_CONFIG, ['node', 'i', '--preset=minimal']);
    expect(r.preset).toBe('minimal');
    expect(r.layout).toBe('singleline');
  });
  it('parses --icons=none', () => { expect(mergeCliFlags(DEFAULT_CONFIG, ['node', 'i', '--icons=none']).icons).toBe('none'); });

  describe('a preset flag replaces the preset it overrides', () => {
    const minimal = mergeCliFlags(DEFAULT_CONFIG, ['node', 'i', '--minimal']);

    it('--preset=full over a minimal config restores the toggles minimal turned off', () => {
      const r = mergeCliFlags(minimal, ['node', 'i', '--preset=full']);
      expect(r.display).toEqual(mergeCliFlags(DEFAULT_CONFIG, ['node', 'i', '--full']).display);
      expect(r.display.tools).toBe(true);
    });
    it('--full over a minimal config restores the toggles minimal turned off', () => {
      expect(mergeCliFlags(minimal, ['node', 'i', '--full']).display.tokens).toBe(true);
    });
    it('--balanced over a minimal config matches --balanced alone', () => {
      const r = mergeCliFlags(minimal, ['node', 'i', '--balanced']);
      expect(r.display).toEqual(mergeCliFlags(DEFAULT_CONFIG, ['node', 'i', '--balanced']).display);
    });
    it('--minimal over a full config still turns the minimal toggles off', () => {
      const r = mergeCliFlags(mergeCliFlags(DEFAULT_CONFIG, ['node', 'i', '--full']), ['node', 'i', '--minimal']);
      expect(r.display.tools).toBe(false);
    });
    it('keeps the context thresholds', () => {
      const base = { ...DEFAULT_CONFIG, display: { ...DEFAULT_CONFIG.display, contextWarningThreshold: 55, contextCriticalThreshold: 75 } };
      const r = mergeCliFlags(base, ['node', 'i', '--full']);
      expect(r.display.contextWarningThreshold).toBe(55);
      expect(r.display.contextCriticalThreshold).toBe(75);
    });
  });
});

describe('saveConfig', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'cc-save-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it('creates config.json with only the three wizard keys', () => {
    saveConfig({ preset: 'balanced', icons: 'nerd' }, join(dir, 'config.json'));
    const content = JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8'));
    expect(content).toEqual({ preset: 'balanced', icons: 'nerd' });
  });

  it('writes with 0o600 permissions', () => {
    const p = join(dir, 'config.json');
    saveConfig({ preset: 'minimal', icons: 'nerd' }, p);
    const mode = statSync(p).mode & 0o777;
    expect(mode).toBe(0o600);
  });

  it('preserves other keys in an existing config', () => {
    const p = join(dir, 'config.json');
    writeFileSync(p, JSON.stringify({
      display: { tokens: false },
      colors: { mode: 'truecolor' },
      preset: 'full',
    }));
    saveConfig({ preset: 'balanced', theme: 'dracula', icons: 'nerd' }, p);
    const content = JSON.parse(readFileSync(p, 'utf8'));
    expect(content).toEqual({
      display: { tokens: false },
      colors: { mode: 'truecolor' },
      preset: 'balanced',
      theme: 'dracula',
      icons: 'nerd',
    });
  });

  it('keeps the subagentRow block the lumira-agentrow mod reads', () => {
    const p = join(dir, 'config.json');
    const block = { cost: false, sparkline: true };
    writeFileSync(p, JSON.stringify({ subagentRow: block, preset: 'full' }));
    saveConfig({ preset: 'minimal', icons: 'none' }, p);
    expect(JSON.parse(readFileSync(p, 'utf8')).subagentRow).toEqual(block);
  });

  it('loads a config carrying a subagentRow block without complaint', () => {
    const p = join(dir, 'config.json');
    writeFileSync(p, JSON.stringify({ subagentRow: { cost: false } }));
    expect(() => loadConfig(dir)).not.toThrow();
  });

  it.each([
    ['malformed JSON', 'not { valid json'],
    ['JSON null', 'null'],
    ['a JSON array', '[1]'],
  ])('refuses to overwrite a config holding %s', (_label, contents) => {
    const p = join(dir, 'config.json');
    writeFileSync(p, contents);
    expect(() => saveConfig({ preset: 'minimal', icons: 'emoji' }, p)).toThrow(/(not valid JSON|not a JSON object).*nothing was changed/);
    expect(readFileSync(p, 'utf8')).toBe(contents);
  });

  it('writes through a symlinked config.json and keeps the link', () => {
    const target = join(dir, 'real-config.json');
    writeFileSync(target, JSON.stringify({ display: { tokens: false } }));
    const p = join(dir, 'config.json');
    symlinkSync(target, p);
    saveConfig({ preset: 'minimal', icons: 'nerd' }, p);
    expect(lstatSync(p).isSymbolicLink()).toBe(true);
    expect(JSON.parse(readFileSync(target, 'utf8'))).toEqual({ display: { tokens: false }, preset: 'minimal', icons: 'nerd' });
  });

  it('omits theme key when undefined in input', () => {
    const p = join(dir, 'config.json');
    saveConfig({ preset: 'balanced', icons: 'nerd' }, p);
    const content = JSON.parse(readFileSync(p, 'utf8'));
    expect('theme' in content).toBe(false);
  });

  it('creates the parent directory if missing', () => {
    const p = join(dir, 'nested', 'deep', 'config.json');
    saveConfig({ preset: 'full', icons: 'nerd' }, p);
    expect(existsSync(p)).toBe(true);
  });

  it('does not leave a stale .tmp file behind', () => {
    const p = join(dir, 'config.json');
    saveConfig({ preset: 'balanced', icons: 'nerd' }, p);
    expect(existsSync(p + '.tmp')).toBe(false);
  });

  it('removes theme from existing config when new save has no theme', () => {
    const p = join(dir, 'config.json');
    writeFileSync(p, JSON.stringify({ theme: 'dracula', preset: 'full', icons: 'nerd' }));
    saveConfig({ preset: 'full', icons: 'nerd' }, p);  // no theme
    const content = JSON.parse(readFileSync(p, 'utf8'));
    expect('theme' in content).toBe(false);
  });
});

describe('qwen preset migration', () => {
  let dir: string;
  let errSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cc-cfg-qwen-'));
    _resetMigrationFlags();
    errSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    errSpy.mockRestore();
  });

  it('coerces legacy preset "qwen" to "minimal"', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"preset":"qwen"}');
    const c = loadConfig(dir);
    expect(c.preset).toBe('minimal');
    expect(c.layout).toBe('singleline');
  });

  it('writes a deprecation warning to stderr when "qwen" preset is seen', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"preset":"qwen"}');
    loadConfig(dir);
    const calls = errSpy.mock.calls.flat().join('');
    expect(calls).toContain("'qwen' preset is removed");
  });
});

describe('compactionCount display toggle — preset defaults', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'cc-cfg-compact-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it('compactionCount is ON by default (full preset)', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"preset":"full"}');
    expect(loadConfig(dir).display.compactionCount).toBe(true);
  });

  it('compactionCount is ON in balanced preset', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"preset":"balanced"}');
    expect(loadConfig(dir).display.compactionCount).toBe(true);
  });

  it('compactionCount is OFF in minimal preset', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"preset":"minimal"}');
    expect(loadConfig(dir).display.compactionCount).toBe(false);
  });

  it('compactionCount is true when no config file exists (DEFAULT_DISPLAY)', () => {
    expect(loadConfig(join(dir, 'nope')).display.compactionCount).toBe(true);
  });

  it('fastMode is ON in balanced preset', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"preset":"balanced"}');
    expect(loadConfig(dir).display.fastMode).toBe(true);
  });

  it('fastMode is OFF in minimal preset', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"preset":"minimal"}');
    expect(loadConfig(dir).display.fastMode).toBe(false);
  });

  it('fastMode is true when no config file exists (DEFAULT_DISPLAY)', () => {
    expect(loadConfig(join(dir, 'nope')).display.fastMode).toBe(true);
  });

  it('promptCache is ON in balanced preset', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"preset":"balanced"}');
    expect(loadConfig(dir).display.promptCache).toBe(true);
  });

  it('promptCache is OFF in minimal preset', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"preset":"minimal"}');
    expect(loadConfig(dir).display.promptCache).toBe(false);
  });

  it('promptCache is true when no config file exists (DEFAULT_DISPLAY)', () => {
    expect(loadConfig(join(dir, 'nope')).display.promptCache).toBe(true);
  });

  it('promptCache can be turned off explicitly', () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), '{"display":{"promptCache":false}}');
    expect(loadConfig(dir).display.promptCache).toBe(false);
  });
});
