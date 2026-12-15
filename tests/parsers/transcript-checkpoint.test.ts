import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { parseTranscript, _clearTranscriptCache, MAX_LINES } from '../../src/parsers/transcript.js';
import { loadCheckpoint, saveCheckpoint, MAX_CHECKPOINT_TODO_BYTES } from '../../src/parsers/transcript-checkpoint.js';

const ROOT = join(tmpdir(), `lumira-checkpoint-${process.pid}`);
const FIXTURES = join(import.meta.dirname, '..', 'fixtures');
const NOW = new Date('2026-05-01T12:00:00Z');

let seq = 0;
let dir: string;
let cacheDir: string;
let file: string;

function lines(name: string): string[] {
  return readFileSync(join(FIXTURES, name), 'utf8').split('\n').filter(l => l.trim());
}

async function cold(path: string) {
  _clearTranscriptCache();
  return parseTranscript(path);
}

async function warm(path: string) {
  _clearTranscriptCache();
  return parseTranscript(path, { diskCacheDir: cacheDir });
}

function checkpointFiles(): string[] {
  return existsSync(cacheDir) ? readdirSync(cacheDir).filter(f => f.endsWith('.json')) : [];
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  dir = join(ROOT, `t${++seq}`);
  cacheDir = join(dir, 'cache');
  mkdirSync(dir, { recursive: true });
  file = join(dir, 'session.jsonl');
  _clearTranscriptCache();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(() => {
  rmSync(ROOT, { recursive: true, force: true });
});

describe('transcript checkpoint resume', () => {
  it.each([
    'transcript-basic.jsonl',
    'transcript-agent-tool.jsonl',
    'transcript-todos.jsonl',
    'transcript-effort.jsonl',
  ])('resuming %s from every line boundary equals a cold parse', async name => {
    const all = lines(name);
    const full = join(dir, 'full.jsonl');
    writeFileSync(full, all.join('\n') + '\n');
    const expected = await cold(full);
    for (let cut = 0; cut <= all.length; cut++) {
      rmSync(cacheDir, { recursive: true, force: true });
      writeFileSync(file, all.slice(0, cut).map(l => l + '\n').join(''));
      await warm(file);
      appendFileSync(file, all.slice(cut).map(l => l + '\n').join(''));
      const resumed = await warm(file);
      expect(resumed, `cut at line ${cut}`).toEqual(expected);
    }
  });

  it('resolves a numeric TaskUpdate against todos created before the checkpoint', async () => {
    const create = (id: string, subject: string) => JSON.stringify({ timestamp: '2026-05-01T10:00:00Z', message: { content: [{ type: 'tool_use', id, name: 'TaskCreate', input: { subject } }] } });
    const update = JSON.stringify({ timestamp: '2026-05-01T10:01:00Z', message: { content: [{ type: 'tool_use', id: 'u1', name: 'TaskUpdate', input: { taskId: '2', status: 'completed' } }] } });
    writeFileSync(file, create('c1', 'one') + '\n' + create('c2', 'two') + '\n');
    await warm(file);
    appendFileSync(file, update + '\n');
    const resumed = await warm(file);
    expect(resumed.todos.map(t => t.status)).toEqual(['pending', 'completed']);
    writeFileSync(join(dir, 'full.jsonl'), create('c1', 'one') + '\n' + create('c2', 'two') + '\n' + update + '\n');
    expect(resumed).toEqual(await cold(join(dir, 'full.jsonl')));
  });

  it('keeps a tool completed when its tool_use is re-emitted after the checkpoint', async () => {
    const use = JSON.stringify({ timestamp: '2026-05-01T10:00:00Z', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }] } });
    const result = JSON.stringify({ timestamp: '2026-05-01T10:00:01Z', message: { content: [{ type: 'tool_result', tool_use_id: 't1' }] } });
    writeFileSync(file, use + '\n' + result + '\n');
    await warm(file);
    appendFileSync(file, use + '\n');
    const resumed = await warm(file);
    expect(resumed.tools).toHaveLength(1);
    expect(resumed.tools[0].status).toBe('completed');
  });

  it('consumes a partial trailing line only once it is complete', async () => {
    const a = JSON.stringify({ timestamp: '2026-05-01T10:00:00Z', message: { content: [{ type: 'tool_use', id: 'a', name: 'Read', input: { file_path: '/x' } }] } });
    const b = JSON.stringify({ timestamp: '2026-05-01T10:00:02Z', message: { content: [{ type: 'tool_use', id: 'b', name: 'Edit', input: { file_path: '/y' } }] } });
    writeFileSync(file, a + '\n' + b.slice(0, 40));
    const partial = await warm(file);
    expect(partial.tools.map(t => t.id)).toEqual(['a']);
    appendFileSync(file, b.slice(40) + '\n');
    const done = await warm(file);
    expect(done.tools.map(t => t.id)).toEqual(['a', 'b']);
    expect(done.tools).toHaveLength(2);
  });

  it('does a full reparse when the file is replaced by a different shorter one', async () => {
    const all = lines('transcript-basic.jsonl');
    writeFileSync(file, all.map(l => l + '\n').join(''));
    await warm(file);
    writeFileSync(file, all.slice(0, 2).map(l => l + '\n').join(''));
    const replaced = await warm(file);
    expect(replaced).toEqual(await cold(file));
  });

  it('does a full reparse when the head of the file changed but the size grew', async () => {
    const mk = (id: string) => JSON.stringify({ timestamp: '2026-05-01T10:00:00Z', message: { content: [{ type: 'tool_use', id, name: 'Read', input: { file_path: '/x' } }] } }) + '\n';
    writeFileSync(file, mk('aaaa'));
    await warm(file);
    writeFileSync(file, mk('bbbb') + mk('cccc'));
    const replaced = await warm(file);
    expect(replaced.tools.map(t => t.id)).toEqual(['bbbb', 'cccc']);
  });

  it('recovers from a corrupt checkpoint and rewrites it', async () => {
    const all = lines('transcript-basic.jsonl');
    writeFileSync(file, all.map(l => l + '\n').join(''));
    const first = await warm(file);
    const [cp] = checkpointFiles();
    writeFileSync(join(cacheDir, cp), '{not json');
    const second = await warm(file);
    expect(second).toEqual(first);
    expect(() => JSON.parse(readFileSync(join(cacheDir, cp), 'utf8'))).not.toThrow();
  });

  it('ignores a checkpoint whose schema version differs', async () => {
    const all = lines('transcript-basic.jsonl');
    writeFileSync(file, all.map(l => l + '\n').join(''));
    const first = await warm(file);
    const [cp] = checkpointFiles();
    const p = join(cacheDir, cp);
    const doc = JSON.parse(readFileSync(p, 'utf8'));
    doc.schema = -1;
    doc.tools = [];
    writeFileSync(p, JSON.stringify(doc));
    expect(await warm(file)).toEqual(first);
  });

  it('ignores a checkpoint that is a symlink', async () => {
    const all = lines('transcript-basic.jsonl');
    writeFileSync(file, all.map(l => l + '\n').join(''));
    const first = await warm(file);
    const [cp] = checkpointFiles();
    const p = join(cacheDir, cp);
    const decoy = join(dir, 'decoy.json');
    const doc = JSON.parse(readFileSync(p, 'utf8'));
    doc.tools = [];
    doc.agents = [];
    doc.todos = [];
    writeFileSync(decoy, JSON.stringify(doc));
    rmSync(p);
    symlinkSync(decoy, p);
    expect(await warm(file)).toEqual(first);
  });

  it.skipIf(process.platform === 'win32')('writes the checkpoint 0600 inside a 0700 directory', async () => {
    writeFileSync(file, lines('transcript-basic.jsonl').map(l => l + '\n').join(''));
    await warm(file);
    const [cp] = checkpointFiles();
    expect(statSync(join(cacheDir, cp)).mode & 0o777).toBe(0o600);
    expect(statSync(cacheDir).mode & 0o777).toBe(0o700);
  });

  it('touches no disk cache when no diskCacheDir is given', async () => {
    writeFileSync(file, lines('transcript-basic.jsonl').map(l => l + '\n').join(''));
    await cold(file);
    expect(existsSync(cacheDir)).toBe(false);
  });

  it('leaves a valid checkpoint after two parallel parses', async () => {
    writeFileSync(file, lines('transcript-basic.jsonl').map(l => l + '\n').join(''));
    _clearTranscriptCache();
    const [a, b] = await Promise.all([
      parseTranscript(file, { diskCacheDir: cacheDir }),
      parseTranscript(file, { diskCacheDir: cacheDir }),
    ]);
    expect(a).toEqual(b);
    for (const f of checkpointFiles()) expect(() => JSON.parse(readFileSync(join(cacheDir, f), 'utf8'))).not.toThrow();
    expect(await warm(file)).toEqual(a);
  });

  it('keeps applying lines that are appended after the file passed MAX_LINES lines', async () => {
    const mk = (i: number) => JSON.stringify({ timestamp: '2026-05-01T10:00:00Z', message: { content: [{ type: 'tool_use', id: `t${i}`, name: 'Read', input: { file_path: `/f${i}` } }] } }) + '\n';
    const first = Array.from({ length: MAX_LINES - 10 }, (_, i) => mk(i)).join('');
    const rest = Array.from({ length: 30 }, (_, i) => mk(MAX_LINES - 10 + i)).join('');
    writeFileSync(file, first);
    await warm(file);
    appendFileSync(file, rest);
    const resumed = await warm(file);
    expect(resumed.tools.at(-1)?.id).toBe(`t${MAX_LINES + 19}`);
    expect(await warm(file)).toEqual(resumed);
  });
  it('should_keep_a_loadable_checkpoint_when_a_todo_id_is_not_a_string', async () => {
    const todoWrite = JSON.stringify({ timestamp: '2026-05-01T10:00:00Z', message: { content: [{ type: 'tool_use', id: 'tw', name: 'TodoWrite', input: { todos: [{ id: 7, content: 'numeric id', status: 'pending' }, { id: { x: 1 }, content: 'object id', status: 'in_progress' }] } }] } }) + '\n';
    const taskCreate = JSON.stringify({ timestamp: '2026-05-01T10:00:01Z', message: { content: [{ type: 'tool_use', id: 'tc', name: 'TaskCreate', input: { taskId: 42, subject: 'numeric task id' } }] } }) + '\n';
    writeFileSync(file, todoWrite + taskCreate);
    const first = await warm(file);
    expect(first.todos.map(t => t.content)).toEqual(['numeric id', 'object id', 'numeric task id']);
    expect(first.todos.every(t => typeof t.id === 'string')).toBe(true);
    expect(loadCheckpoint(cacheDir, resolve(file))).not.toBeNull();
  });

  it('should_not_write_a_checkpoint_whose_utf8_size_is_over_the_load_cap', () => {
    const cjk = '\u3042'.repeat(3 * 1024 * 1024);
    expect(cjk.length).toBeLessThan(8 * 1024 * 1024);
    expect(Buffer.byteLength(cjk)).toBeGreaterThan(8 * 1024 * 1024);
    saveCheckpoint(cacheDir, resolve(file), cjk);
    expect(checkpointFiles()).toEqual([]);
  });

  it('does not re-read bytes it already consumed', async () => {
    const filler = JSON.stringify({ timestamp: '2026-05-01T10:00:00Z', message: { content: [{ type: 'text', text: 'x'.repeat(500) }] } }) + '\n';
    const target = (id: string) => JSON.stringify({ timestamp: '2026-05-01T10:00:00Z', message: { content: [{ type: 'tool_use', id, name: 'Read', input: { file_path: '/m' } }] } }) + '\n';
    const before = filler.repeat(12);
    const after = filler.repeat(12);
    writeFileSync(file, before + target('midtool') + after);
    await warm(file);
    writeFileSync(file, before + target('MIDTOOL') + after);
    appendFileSync(file, target('newtool'));
    const resumed = await warm(file);
    expect(resumed.tools.map(t => t.id)).toEqual(['midtool', 'newtool']);
  });

  it('rejects a checkpoint with a negative offset and recovers with a full parse', async () => {
    writeFileSync(file, lines('transcript-basic.jsonl').map(l => l + '\n').join(''));
    const first = await warm(file);
    const [cp] = checkpointFiles();
    const p = join(cacheDir, cp);
    const doc = JSON.parse(readFileSync(p, 'utf8'));
    doc.offset = -5;
    writeFileSync(p, JSON.stringify(doc));
    expect(await warm(file)).toEqual(first);
    expect(JSON.parse(readFileSync(p, 'utf8')).offset).toBeGreaterThan(0);
  });

  it('sanitises and validates tool fields loaded from a tampered checkpoint', async () => {
    writeFileSync(file, lines('transcript-tools.jsonl').map(l => l + '\n').join(''));
    const first = await warm(file);
    const [cp] = checkpointFiles();
    const p = join(cacheDir, cp);
    const doc = JSON.parse(readFileSync(p, 'utf8'));
    doc.tools[0].name = 'Ba\u001b[31msh';
    doc.tools[1].target = 42;
    writeFileSync(p, JSON.stringify(doc));
    const second = await warm(file);
    expect(second).toEqual(first);
  });

  describe('invalidates a checkpoint whose entries have non-string fields', () => {
    type Doc = { tools: Array<Record<string, unknown>>; agents: Array<Record<string, unknown>>; todos: Array<Record<string, unknown>>; subagents: { agents: Array<Record<string, unknown>> } };
    const tamper: Array<[string, (doc: Doc) => void]> = [
      ['tool id', d => { d.tools[0].id = 5; }],
      ['agent id', d => { d.agents[0].id = 5; }],
      ['agent model', d => { d.agents[0].model = 5; }],
      ['agent description', d => { d.agents[0].description = { x: 1 }; }],
      ['todo id', d => { d.todos[0].id = 5; }],
      ['subagent model', d => { d.subagents.agents[0].model = 5; }],
    ];
    const prepare = async (): Promise<{ p: string; doc: Doc }> => {
      writeFileSync(file, lines('transcript-agent-tool.jsonl').concat(lines('transcript-todos.jsonl')).map(l => l + '\n').join(''));
      await warm(file);
      const p = join(cacheDir, checkpointFiles()[0]);
      const doc = JSON.parse(readFileSync(p, 'utf8')) as Doc;
      (doc as { subagents: unknown }).subagents = { dir: null, agents: [{ id: 'sa', type: 'x', status: 'running', startTime: 1 }] };
      return { p, doc };
    };

    it('control: the same document loads when nothing is tampered with', async () => {
      const { p, doc } = await prepare();
      writeFileSync(p, JSON.stringify(doc));
      expect(loadCheckpoint(cacheDir, resolve(file))).not.toBeNull();
    });

    it.each(tamper)('%s', async (_name, mutate) => {
      const { p, doc } = await prepare();
      expect(doc.tools.length).toBeGreaterThan(0);
      expect(doc.agents.length).toBeGreaterThan(0);
      expect(doc.todos.length).toBeGreaterThan(0);
      mutate(doc);
      writeFileSync(p, JSON.stringify(doc));
      expect(loadCheckpoint(cacheDir, resolve(file))).toBeNull();
    });
  });

  describe('a transcript with more todo text than the checkpoint keeps', () => {
    const BIG = 'x'.repeat(1000);
    const count = Math.ceil(MAX_CHECKPOINT_TODO_BYTES / 1000) + 400;
    const line = (block: object) => JSON.stringify({ timestamp: '2026-05-01T10:00:00Z', message: { content: [block] } }) + '\n';
    const create = (i: number, withTaskId: boolean) => line({ type: 'tool_use', id: `c${i}`, name: 'TaskCreate', input: { ...(withTaskId ? { taskId: `t${i}` } : {}), subject: `task ${i} ${BIG}` } });
    const update = (taskId: string) => line({ type: 'tool_use', id: `u-${taskId}`, name: 'TaskUpdate', input: { taskId, status: 'completed' } });
    const body = (withTaskId: boolean): string => Array.from({ length: count }, (_, i) => create(i, withTaskId)).join('');
    const savedDoc = () => JSON.parse(readFileSync(join(cacheDir, checkpointFiles()[0]), 'utf8')) as { todos: Array<{ content: string }>; taskIds: Array<[string, number]> };
    const doneNumbers = (todos: Array<{ content: string; status: string }>) => todos.filter(t => t.status === 'completed').map(t => t.content.split(' ')[1]);

    it('trims the oldest todos to the byte budget and keeps the checkpoint', async () => {
      writeFileSync(file, body(true));
      await warm(file);
      expect(checkpointFiles()).toHaveLength(1);
      const doc = savedDoc();
      expect(doc.todos.length).toBeGreaterThan(0);
      expect(doc.todos.length).toBeLessThan(count);
      expect(Buffer.byteLength(JSON.stringify(doc.todos))).toBeLessThanOrEqual(MAX_CHECKPOINT_TODO_BYTES);
    });

    it('does not trim a long list of short todos that fits the byte budget', async () => {
      const short = Array.from({ length: 25_000 }, (_, i) => line({ type: 'tool_use', id: `s${i}`, name: 'TaskCreate', input: { taskId: `t${i}`, subject: `task ${i}` } })).join('');
      writeFileSync(file, short);
      await warm(file);
      expect(savedDoc().todos).toHaveLength(25_000);
    });

    it('re-points every kept task id at the todo it named', async () => {
      writeFileSync(file, body(true));
      await warm(file);
      const doc = savedDoc();
      expect(doc.taskIds.length).toBeGreaterThan(0);
      for (const [id, idx] of doc.taskIds) expect(doc.todos[idx].content.startsWith(`task ${id.slice(1)} `)).toBe(true);
    });

    it('completes the right task after resuming, and ignores an id that was dropped', async () => {
      writeFileSync(file, body(true));
      await warm(file);
      const keep = count - 5;
      appendFileSync(file, update(`t${keep}`) + update('t0'));
      expect(doneNumbers((await warm(file)).todos)).toEqual([String(keep)]);
    });

    it('resolves a numeric TaskUpdate to the same todo as a cold parse, and ignores a dropped one', async () => {
      writeFileSync(file, body(false));
      await warm(file);
      appendFileSync(file, update(String(count - 2)) + update('3'));
      const resumed = await warm(file);
      writeFileSync(join(dir, 'full.jsonl'), readFileSync(file));
      const coldDone = doneNumbers((await cold(join(dir, 'full.jsonl'))).todos);
      expect(coldDone).toEqual(['2', String(count - 3)]);
      expect(doneNumbers(resumed.todos)).toEqual([String(count - 3)]);
    });

    it('keeps numeric ids exact across a second trim on top of an already-trimmed checkpoint', async () => {
      writeFileSync(file, body(false));
      await warm(file);
      const extra = 600;
      appendFileSync(file, Array.from({ length: extra }, (_, i) => create(count + i, false)).join(''));
      await warm(file);
      const total = count + extra;
      appendFileSync(file, update(String(total - 2)) + update('5'));
      expect(doneNumbers((await warm(file)).todos)).toEqual([String(total - 3)]);
    });

    it('does not carry the trim offset over a TodoWrite that replaces the whole list', async () => {
      writeFileSync(file, body(false));
      await warm(file);
      const todoWrite = line({ type: 'tool_use', id: 'tw', name: 'TodoWrite', input: { todos: [{ content: 'alpha', status: 'pending' }, { content: 'beta', status: 'pending' }, { content: 'gamma', status: 'pending' }] } });
      appendFileSync(file, todoWrite + update('2'));
      const resumed = await warm(file);
      expect(resumed.todos.filter(t => t.status === 'completed').map(t => t.content)).toEqual(['beta']);
    });

    describe('the debug log', () => {
      const prev = process.env['LUMIRA_DEBUG'];
      let written: string[];
      beforeEach(() => {
        process.env['LUMIRA_DEBUG'] = '1';
        vi.resetModules();
        written = [];
        vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true; });
      });
      afterEach(() => {
        vi.restoreAllMocks();
        if (prev === undefined) delete process.env['LUMIRA_DEBUG'];
        else process.env['LUMIRA_DEBUG'] = prev;
      });

      it('says when todos were trimmed to fit', async () => {
        const fresh = await import('../../src/parsers/transcript.js');
        writeFileSync(file, body(true));
        await fresh.parseTranscript(file, { diskCacheDir: cacheDir });
        expect(written.join('')).toMatch(/trimmed .*todos/);
      });

      it('says when saveCheckpoint skips a checkpoint for being too large', async () => {
        const fresh = await import('../../src/parsers/transcript-checkpoint.js');
        fresh.saveCheckpoint(cacheDir, resolve(file), 'x'.repeat(8 * 1024 * 1024 + 1));
        expect(written.join('')).toMatch(/too large/);
        expect(checkpointFiles()).toEqual([]);
      });
    });
  });

  it('refuses a cache directory that is group or world writable', async () => {
    mkdirSync(cacheDir, { recursive: true, mode: 0o777 });
    chmodSync(cacheDir, 0o777);
    writeFileSync(file, lines('transcript-basic.jsonl').map(l => l + '\n').join(''));
    await warm(file);
    expect(checkpointFiles()).toEqual([]);
  });

  it('removes the temp file when the write fails and sweeps stale temp files', async () => {
    mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
    const stale = join(cacheDir, 'old.json.deadbeef.tmp');
    writeFileSync(stale, 'x');
    const old = new Date(Date.now() - 2 * 3600 * 1000);
    utimesSync(stale, old, old);
    writeFileSync(file, lines('transcript-basic.jsonl').map(l => l + '\n').join(''));
    for (let i = 0; i < 22; i++) {
      const other = join(dir, `s${i}.jsonl`);
      writeFileSync(other, lines('transcript-basic.jsonl').map(l => l + '\n').join(''));
      await warm(other);
    }
    expect(existsSync(stale)).toBe(false);
    expect(readdirSync(cacheDir).filter(f => f.endsWith('.tmp'))).toEqual([]);
    expect(checkpointFiles().length).toBeLessThanOrEqual(20);
  });

  it('round-trips an unparseable timestamp the way a cold parse sees it', async () => {
    const bad = JSON.stringify({ timestamp: 'not-a-date', message: { content: [{ type: 'tool_use', id: 'x', name: 'Read', input: { file_path: '/a' } }] } }) + '\n';
    const good = JSON.stringify({ timestamp: '2026-05-01T10:00:00Z', message: { content: [{ type: 'tool_use', id: 'y', name: 'Read', input: { file_path: '/b' } }] } }) + '\n';
    writeFileSync(file, bad);
    await warm(file);
    appendFileSync(file, good);
    const resumed = await warm(file);
    writeFileSync(join(dir, 'full.jsonl'), bad + good);
    expect(resumed).toEqual(await cold(join(dir, 'full.jsonl')));
    expect(Number.isNaN(resumed.sessionStart?.getTime())).toBe(true);
  });

  it('resumes correctly across 1 MiB read chunks with multibyte text and CRLF', async () => {
    const mk = (i: number, text: string) => JSON.stringify({ timestamp: '2026-05-01T10:00:00Z', message: { content: [{ type: 'text', text }, { type: 'tool_use', id: `m${i}`, name: 'Read', input: { file_path: `/f${i}` } }] } });
    const rows: string[] = [];
    for (let i = 0; i < 40; i++) rows.push(mk(i, '日本語🙂'.repeat(8000 + (i % 7) * 311)));
    const first = rows.slice(0, 25).join('\r\n') + '\r\n';
    const rest = rows.slice(25).join('\r\n') + '\r\n';
    writeFileSync(file, first);
    expect(statSync(file).size).toBeGreaterThan(2 * 1024 * 1024);
    await warm(file);
    appendFileSync(file, rest);
    const resumed = await warm(file);
    writeFileSync(join(dir, 'full.jsonl'), first + rest);
    expect(resumed).toEqual(await cold(join(dir, 'full.jsonl')));
    expect(resumed.tools.map(t => t.id)).toEqual(Array.from({ length: 20 }, (_, i) => `m${20 + i}`));
  });

  it('keeps only a bounded window of tools in the checkpoint but still reports the latest', async () => {
    const mk = (i: number, done: boolean) => JSON.stringify({ timestamp: '2026-05-01T10:00:00Z', message: { content: [{ type: 'tool_use', id: `b${i}`, name: 'Read', input: { file_path: `/f${i}` } }, ...(done ? [{ type: 'tool_result', tool_use_id: `b${i}` }] : [])] } }) + '\n';
    let body = mk(0, false);
    for (let i = 1; i < 400; i++) body += mk(i, true);
    writeFileSync(file, body);
    await warm(file);
    const [cp] = checkpointFiles();
    const doc = JSON.parse(readFileSync(join(cacheDir, cp), 'utf8'));
    expect(doc.tools.length).toBeLessThanOrEqual(201);
    expect(doc.tools.some((t: { id: string }) => t.id === 'b0')).toBe(true);
    appendFileSync(file, mk(400, true));
    const resumed = await warm(file);
    expect(resumed.tools.at(-1)?.id).toBe('b400');
    expect(resumed.tools).toHaveLength(20);
  });
});
