import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readBoundedText, MAX_READ_BYTES } from '../../src/utils/bounded-read.js';

describe('readBoundedText', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lumira-bounded-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it('reads a small file whole', () => {
    const f = join(dir, 'a.txt');
    writeFileSync(f, 'héllo\n');
    expect(readBoundedText(f)).toBe('héllo\n');
  });

  it('refuses a file larger than the cap instead of returning a prefix of it', () => {
    const f = join(dir, 'big.txt');
    writeFileSync(f, 'x'.repeat(MAX_READ_BYTES + 1));
    expect(() => readBoundedText(f)).toThrow(/too large/);
  });

  it('reads a file of exactly the cap', () => {
    const f = join(dir, 'exact.txt');
    writeFileSync(f, 'x'.repeat(MAX_READ_BYTES));
    expect(readBoundedText(f)).toHaveLength(MAX_READ_BYTES);
  });

  it('honours an explicit cap', () => {
    const f = join(dir, 'b.txt');
    writeFileSync(f, 'abcdefghij');
    expect(readBoundedText(f, 10)).toBe('abcdefghij');
    expect(() => readBoundedText(f, 4)).toThrow(/too large/);
  });

  it.skipIf(process.platform === 'win32')('refuses a character device instead of reading it forever', () => {
    expect(() => readBoundedText('/dev/zero')).toThrow(/regular file/);
  });

  it.skipIf(process.platform === 'win32')('refuses a symlink to a character device', () => {
    const l = join(dir, 'zero');
    symlinkSync('/dev/zero', l);
    expect(() => readBoundedText(l)).toThrow(/regular file/);
  });

  it.skipIf(process.platform === 'win32')('refuses a FIFO without blocking on open', () => {
    const p = join(dir, 'pipe');
    execFileSync('mkfifo', [p]);
    expect(() => readBoundedText(p)).toThrow(/regular file/);
  });

  it('throws on a missing file like readFileSync does', () => {
    expect(() => readBoundedText(join(dir, 'nope'))).toThrow();
  });
});
