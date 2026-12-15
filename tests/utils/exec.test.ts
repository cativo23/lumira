import { describe, it, expect } from 'vitest';
import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { safeExec } from '../../src/utils/exec.js';

describe('safeExec', () => {
  it('returns stdout without the trailing newline on success', async () => {
    const result = await safeExec('echo', ['hello world']);
    expect(result).toBe('hello world');
  });
  it('keeps leading whitespace that is part of the output', async () => {
    const result = await safeExec('printf', [' M a.ts\n?? b.ts\n']);
    expect(result).toBe(' M a.ts\n?? b.ts');
  });
  it('returns empty string on command failure', async () => {
    const result = await safeExec('false', []);
    expect(result).toBe('');
  });
  it('returns empty string on non-existent command', async () => {
    const result = await safeExec('nonexistent-command-xyz', []);
    expect(result).toBe('');
  });
  it('respects timeout', async () => {
    const result = await safeExec('sleep', ['10'], { timeoutMs: 100 });
    expect(result).toBe('');
  });
  it('passes cwd option', async () => {
    const dir = realpathSync(tmpdir());
    const result = await safeExec('pwd', [], { cwd: dir });
    expect(realpathSync(result as string)).toBe(dir);
  });
});
