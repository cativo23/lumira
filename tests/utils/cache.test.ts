import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, statSync, utimesSync, existsSync, chmodSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readTtlCache, writeTtlCache, isMtimeFresh } from '../../src/utils/cache.js';

const uid = process.getuid?.() ?? 'default';

describe('TTL cache', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lumira-test-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it('returns null for missing cache', () => {
    expect(readTtlCache<{ x: number }>('nonexistent', dir)).toBeNull();
  });
  it('should_not_throw_when_the_cache_dir_path_is_a_file', () => {
    writeFileSync(join(dir, `lumira-${uid}`), 'planted');
    expect(() => writeTtlCache('k', { x: 1 }, dir)).not.toThrow();
    expect(readTtlCache('k', dir)).toBeNull();
  });
  it('should_not_throw_when_the_parent_dir_is_missing_or_unwritable', () => {
    expect(() => writeTtlCache('k', { x: 1 }, join(dir, 'does', 'not', 'exist', 'file.txt', 'x'))).not.toThrow();
  });
  describe.skipIf(process.platform === 'win32')('an untrusted cache directory', () => {
    it('ignores and does not write into a group- or world-writable directory', () => {
      const cacheDir = join(dir, `lumira-${uid}`);
      mkdirSync(cacheDir, { recursive: true });
      writeFileSync(join(cacheDir, 'k.json'), JSON.stringify({ x: 1 }));
      chmodSync(cacheDir, 0o777);
      expect(readTtlCache('k', dir)).toBeNull();
      writeTtlCache('fresh', { x: 2 }, dir);
      expect(existsSync(join(cacheDir, 'fresh.json'))).toBe(false);
    });

    it('does not follow a symlinked cache directory', () => {
      const target = join(dir, 'elsewhere');
      mkdirSync(target, { mode: 0o700 });
      symlinkSync(target, join(dir, `lumira-${uid}`));
      writeTtlCache('k', { x: 1 }, dir);
      expect(existsSync(join(target, 'k.json'))).toBe(false);
      expect(readTtlCache('k', dir)).toBeNull();
    });

    it('says why under LUMIRA_DEBUG when it refuses the directory', async () => {
      const prev = process.env['LUMIRA_DEBUG'];
      process.env['LUMIRA_DEBUG'] = '1';
      vi.resetModules();
      const written: string[] = [];
      vi.spyOn(process.stderr, 'write').mockImplementation((c: string | Uint8Array) => { written.push(String(c)); return true; });
      try {
        const cacheDir = join(dir, `lumira-${uid}`);
        mkdirSync(cacheDir, { recursive: true });
        chmodSync(cacheDir, 0o777);
        const fresh = await import('../../src/utils/cache.js');
        expect(fresh.readTtlCache('k', dir)).toBeNull();
        expect(written.join('')).toMatch(/not private/);
      } finally {
        vi.restoreAllMocks();
        if (prev === undefined) delete process.env['LUMIRA_DEBUG'];
        else process.env['LUMIRA_DEBUG'] = prev;
      }
    });

    it('tightens nothing and still serves a private directory it created', () => {
      writeTtlCache('k', { x: 1 }, dir);
      expect(statSync(join(dir, `lumira-${uid}`)).mode & 0o077).toBe(0);
      expect(readTtlCache<{ x: number }>('k', dir)).toEqual({ x: 1 });
    });
  });

  it('writes and reads fresh cache', () => {
    writeTtlCache('test-key', { value: 42 }, dir);
    const result = readTtlCache<{ value: number }>('test-key', dir, 5000);
    expect(result).toEqual({ value: 42 });
  });
  it('creates per-user subdirectory', () => {
    writeTtlCache('test-key', { value: 1 }, dir);
    expect(existsSync(join(dir, `lumira-${uid}`))).toBe(true);
  });
  it('returns null for expired cache', () => {
    const cacheDir = join(dir, `lumira-${uid}`);
    mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
    const filePath = join(cacheDir, 'test-key.json');
    writeFileSync(filePath, JSON.stringify({ value: 42 }), { mode: 0o600 });
    const past = new Date(Date.now() - 10_000);
    utimesSync(filePath, past, past);
    const result = readTtlCache<{ value: number }>('test-key', dir, 5000);
    expect(result).toBeNull();
  });
});

describe('isMtimeFresh', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lumira-test-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it('returns false for non-existent file', () => {
    expect(isMtimeFresh('/nonexistent/file', { mtime: 0, size: 0 })).toBe(false);
  });
  it('returns true when mtime and size match', () => {
    const filePath = join(dir, 'test.jsonl');
    writeFileSync(filePath, 'hello');
    const stat = statSync(filePath);
    expect(isMtimeFresh(filePath, { mtime: stat.mtimeMs, size: stat.size })).toBe(true);
  });
  it('returns false when file has changed', () => {
    const filePath = join(dir, 'test.jsonl');
    writeFileSync(filePath, 'hello');
    expect(isMtimeFresh(filePath, { mtime: 0, size: 0 })).toBe(false);
  });
});
