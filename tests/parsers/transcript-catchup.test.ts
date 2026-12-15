import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseTranscript, _clearTranscriptCache, MAX_LINES } from '../../src/parsers/transcript.js';

const ROOT = join(tmpdir(), `lumira-catchup-${process.pid}`);

let seq = 0;
let dir: string;
let cacheDir: string;
let file: string;

const filler = JSON.stringify({ timestamp: '2026-05-01T10:00:00Z', message: { content: [{ type: 'text', text: 'x' }] } }) + '\n';
const tool = (id: string) =>
  JSON.stringify({ timestamp: '2026-05-01T10:00:00Z', message: { content: [{ type: 'tool_use', id, name: 'Read', input: { file_path: `/${id}` } }] } }) + '\n';

async function refresh() {
  _clearTranscriptCache();
  return parseTranscript(file, { diskCacheDir: cacheDir });
}

async function refreshesUntilSeen(id: string, max: number): Promise<number | null> {
  for (let i = 1; i <= max; i++) {
    const r = await refresh();
    if (r.tools.some(t => t.id === id)) return i;
  }
  return null;
}

beforeEach(() => {
  dir = join(ROOT, `t${++seq}`);
  cacheDir = join(dir, 'cache');
  mkdirSync(dir, { recursive: true });
  file = join(dir, 'session.jsonl');
  writeFileSync(file, filler.repeat(MAX_LINES + 100) + tool('LateTool'));
});

afterAll(() => {
  rmSync(ROOT, { recursive: true, force: true });
});

describe('a transcript longer than MAX_LINES', () => {
  it('should_show_a_tool_that_comes_after_the_cap_within_a_few_refreshes', async () => {
    const seenAt = await refreshesUntilSeen('LateTool', 4);
    expect(seenAt).not.toBeNull();
    expect(seenAt).toBeLessThanOrEqual(3);
  });

  it('should_not_serve_an_incomplete_parse_from_the_in_memory_cache', async () => {
    const first = await parseTranscript(file, { diskCacheDir: cacheDir });
    const second = await parseTranscript(file, { diskCacheDir: cacheDir });
    const third = await parseTranscript(file, { diskCacheDir: cacheDir });
    expect(first.tools.some(t => t.id === 'LateTool')).toBe(false);
    expect([second, third].some(r => r.tools.some(t => t.id === 'LateTool'))).toBe(true);
  });

  it('should_keep_catching_up_from_a_checkpoint_that_an_older_lumira_marked_truncated', async () => {
    await refresh();
    const [name] = readdirSync(cacheDir).filter(f => f.endsWith('.json'));
    const p = join(cacheDir, name);
    const doc = JSON.parse(readFileSync(p, 'utf8'));
    doc.truncated = true;
    writeFileSync(p, JSON.stringify(doc));
    expect(await refreshesUntilSeen('LateTool', 3)).not.toBeNull();
  });

  it('should_apply_at_most_MAX_LINES_lines_per_call_without_a_disk_cache', async () => {
    _clearTranscriptCache();
    const r = await parseTranscript(file);
    expect(r.tools.some(t => t.id === 'LateTool')).toBe(false);
  });

  describe('the debug log', () => {
    const prev = process.env['LUMIRA_DEBUG'];
    let written: string[];

    beforeEach(() => {
      process.env['LUMIRA_DEBUG'] = '1';
      vi.resetModules();
      written = [];
      vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
        written.push(String(chunk));
        return true;
      });
    });

    afterEach(() => {
      vi.restoreAllMocks();
      if (prev === undefined) delete process.env['LUMIRA_DEBUG'];
      else process.env['LUMIRA_DEBUG'] = prev;
    });

    it('should_say_it_is_catching_up_when_a_checkpoint_can_resume', async () => {
      const fresh = await import('../../src/parsers/transcript.js');
      await fresh.parseTranscript(file, { diskCacheDir: cacheDir });
      expect(written.join('')).toMatch(/catching up over several refreshes/);
    });

    it('should_not_promise_catching_up_when_there_is_no_disk_cache', async () => {
      const fresh = await import('../../src/parsers/transcript.js');
      await fresh.parseTranscript(file);
      const out = written.join('');
      expect(out).toMatch(/no disk cache/);
      expect(out).not.toMatch(/catching up/);
    });
  });
});
