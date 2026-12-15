import { createHash, randomBytes } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, statSync, unlinkSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentEntry, ThinkingEffort, TodoEntry, ToolEntry } from '../types.js';
import { sanitizeTermString } from '../normalize.js';
import { debug } from '../utils/debug.js';
import { dirIsTrusted } from '../utils/trusted-dir.js';
import type { SubagentsDirState } from './subagents.js';

const log = debug('checkpoint');

// Bump whenever the parsing rules or the persisted shape change: an old
// checkpoint would otherwise resume under rules it was not produced with.
export const CHECKPOINT_SCHEMA = 2;

const HEAD_BYTES = 4096;
const TAIL_BYTES = 256;
const MAX_CHECKPOINT_BYTES = 8 * 1024 * 1024;
const MAX_CHECKPOINT_FILES = 20;
const STALE_TMP_MS = 3600 * 1000;
// Only the last few tools/agents are ever rendered, so the checkpoint keeps a
// bounded window (plus anything still running, which a later tool_result must
// be able to complete) instead of every tool call of a very long session.
const KEEP_TOOLS = 200;
const KEEP_AGENTS = 50;
// Past MAX_CHECKPOINT_BYTES the checkpoint is skipped and every refresh
// re-parses the transcript, so a runaway task list is trimmed instead. The
// budget is in bytes (todo text is unbounded) and leaves room for taskIds,
// tools and agents. The oldest todos go first.
export const MAX_CHECKPOINT_TODO_BYTES = 4 * 1024 * 1024;

export interface ParseState {
  /** Byte offset just past the last newline-terminated line already applied. */
  offset: number;
  lineCount: number;
  sessionStart: Date | null;
  compactionCount: number;
  thinkingEffort: ThinkingEffort;
  toolMap: Map<string, ToolEntry>;
  agentMap: Map<string, AgentEntry>;
  todos: TodoEntry[];
  /** Oldest todos trimmed from a resumed checkpoint; shifts the positional TaskUpdate lookup. */
  droppedTodos: number;
  taskIdToIndex: Map<string, number>;
}

export function newParseState(): ParseState {
  return {
    offset: 0,
    lineCount: 0,
    sessionStart: null,
    compactionCount: 0,
    thinkingEffort: '',
    toolMap: new Map(),
    agentMap: new Map(),
    todos: [],
    droppedTodos: 0,
    taskIdToIndex: new Map(),
  };
}

export interface SubagentsCheckpoint {
  dir: SubagentsDirState | null;
  agents: AgentEntry[];
}

export interface Checkpoint {
  state: ParseState;
  ino: number;
  head: string;
  tail: string;
  subagents: SubagentsCheckpoint | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const TOOL_STATUSES = new Set(['running', 'completed', 'error']);

type Timed = { startTime: Date; endTime?: Date };
// An unparseable `timestamp` yields an Invalid Date, which JSON would turn into
// null; encode it explicitly so a resumed parse sees what a cold parse sees.
type Stamp = number | 'invalid';
type SerializedTimed<T extends Timed> = Omit<T, 'startTime' | 'endTime'> & { startTime: Stamp; endTime?: Stamp };

const toStamp = (d: Date): Stamp => (Number.isNaN(d.getTime()) ? 'invalid' : d.getTime());
const fromStamp = (v: Stamp): Date => new Date(v === 'invalid' ? NaN : v);
const isStamp = (v: unknown): v is Stamp => v === 'invalid' || isNum(v);

function toSerializedTimed<T extends Timed>(e: T): SerializedTimed<T> {
  const { startTime, endTime, ...rest } = e;
  const out = { ...rest, startTime: toStamp(startTime) } as SerializedTimed<T>;
  if (endTime) out.endTime = toStamp(endTime);
  return out;
}

function fromSerializedTimed<T extends Timed>(e: SerializedTimed<T>): T {
  const { startTime, endTime, ...rest } = e;
  const out = { ...rest, startTime: fromStamp(startTime) } as unknown as T;
  if (endTime !== undefined) out.endTime = fromStamp(endTime);
  return out;
}

function boundedTail<T extends { status: string }>(entries: T[], keep: number): T[] {
  const recent = entries.slice(-keep);
  const evictedRunning = entries.slice(0, -keep).filter(e => e.status === 'running').slice(-keep);
  return evictedRunning.length > 0 ? [...evictedRunning, ...recent] : recent;
}

export function sha1(buf: Buffer): string {
  return createHash('sha1').update(buf).digest('hex');
}

/** Hashes the first and last bytes of the consumed region; a mismatch means the file was replaced or rewritten. */
export function fingerprint(fd: number, offset: number): { head: string; tail: string } {
  const read = (len: number, pos: number): Buffer => {
    const buf = Buffer.alloc(len);
    const n = len > 0 ? readSync(fd, buf, 0, len, pos) : 0;
    return buf.subarray(0, n);
  };
  const headLen = Math.min(HEAD_BYTES, offset);
  const tailLen = Math.min(TAIL_BYTES, offset);
  return { head: sha1(read(headLen, 0)), tail: sha1(read(tailLen, offset - tailLen)) };
}

function keptTodos(todos: TodoEntry[]): number {
  let bytes = 2;
  let kept = 0;
  for (let i = todos.length - 1; i >= 0; i--) {
    bytes += Buffer.byteLength(JSON.stringify(todos[i])) + 1;
    if (bytes > MAX_CHECKPOINT_TODO_BYTES) break;
    kept++;
  }
  return kept;
}

export function serializeCheckpoint(cp: Checkpoint): string {
  const s = cp.state;
  const dropped = s.todos.length - keptTodos(s.todos);
  if (dropped > 0) log(`warn — trimmed ${dropped} oldest todos from the checkpoint (of ${s.todos.length}) to stay under ${MAX_CHECKPOINT_TODO_BYTES} bytes of todo text`);
  const taskIds: Array<[string, number]> = [];
  for (const [id, index] of s.taskIdToIndex) {
    if (index >= dropped) taskIds.push([id, index - dropped]);
  }
  return JSON.stringify({
    schema: CHECKPOINT_SCHEMA,
    ino: cp.ino,
    head: cp.head,
    tail: cp.tail,
    offset: s.offset,
    lineCount: s.lineCount,
    sessionStart: s.sessionStart ? toStamp(s.sessionStart) : null,
    compactionCount: s.compactionCount,
    thinkingEffort: s.thinkingEffort,
    tools: boundedTail([...s.toolMap.values()], KEEP_TOOLS).map(toSerializedTimed),
    agents: boundedTail([...s.agentMap.values()], KEEP_AGENTS).map(toSerializedTimed),
    todos: dropped > 0 ? s.todos.slice(dropped) : s.todos,
    droppedTodos: s.droppedTodos + dropped,
    taskIds,
    subagents: cp.subagents
      ? { dir: cp.subagents.dir, agents: cp.subagents.agents.map(toSerializedTimed) }
      : null,
  });
}

function validTimed(v: unknown): v is Record<string, unknown> & { id: string } {
  return isRecord(v) && typeof v.id === 'string' && isStamp(v.startTime) && (v.endTime === undefined || isStamp(v.endTime));
}

// Fields are re-validated and re-sanitised on load: the checkpoint is a file
// on disk, so what comes back is not trusted to be what parseTranscript wrote.
function readAgent(v: unknown): AgentEntry | null {
  if (!validTimed(v) || typeof v.type !== 'string' || !TOOL_STATUSES.has(v.status as string)) return null;
  for (const k of ['model', 'description'] as const) {
    if (v[k] !== undefined && typeof v[k] !== 'string') return null;
  }
  const agent = fromSerializedTimed<AgentEntry>(v as unknown as SerializedTimed<AgentEntry>);
  agent.type = sanitizeTermString(agent.type);
  if (agent.model !== undefined) agent.model = sanitizeTermString(agent.model);
  if (agent.description !== undefined) agent.description = sanitizeTermString(agent.description);
  return agent;
}

function deserializeCheckpoint(raw: unknown): Checkpoint | null {
  if (!isRecord(raw) || raw.schema !== CHECKPOINT_SCHEMA) return null;
  if (!isCount(raw.ino) || !isCount(raw.offset) || !isCount(raw.lineCount) || !isCount(raw.compactionCount) || !isCount(raw.droppedTodos)) return null;
  if (typeof raw.head !== 'string' || typeof raw.tail !== 'string') return null;
  if (typeof raw.thinkingEffort !== 'string') return null;
  if (!Array.isArray(raw.tools) || !Array.isArray(raw.agents) || !Array.isArray(raw.todos) || !Array.isArray(raw.taskIds)) return null;
  const state = newParseState();
  state.offset = raw.offset;
  state.lineCount = raw.lineCount;
  state.compactionCount = raw.compactionCount;
  state.droppedTodos = raw.droppedTodos;
  state.thinkingEffort = raw.thinkingEffort as ThinkingEffort;
  if (raw.sessionStart !== null) {
    if (!isStamp(raw.sessionStart)) return null;
    state.sessionStart = fromStamp(raw.sessionStart);
  }
  for (const t of raw.tools) {
    if (!validTimed(t) || typeof t.name !== 'string' || !TOOL_STATUSES.has(t.status as string)) return null;
    if (t.target !== undefined && typeof t.target !== 'string') return null;
    const tool = fromSerializedTimed<ToolEntry>(t as unknown as SerializedTimed<ToolEntry>);
    tool.name = sanitizeTermString(tool.name);
    if (tool.target !== undefined) tool.target = sanitizeTermString(tool.target);
    state.toolMap.set(tool.id, tool);
  }
  for (const a of raw.agents) {
    const agent = readAgent(a);
    if (!agent) return null;
    state.agentMap.set(agent.id, agent);
  }
  for (const t of raw.todos) {
    if (!isRecord(t) || typeof t.content !== 'string' || typeof t.id !== 'string' || !['pending', 'in_progress', 'completed'].includes(t.status as string)) return null;
    state.todos.push(t as unknown as TodoEntry);
  }
  for (const pair of raw.taskIds) {
    if (!Array.isArray(pair) || typeof pair[0] !== 'string' || !isCount(pair[1])) return null;
    state.taskIdToIndex.set(pair[0], pair[1]);
  }
  let subagents: SubagentsCheckpoint | null = null;
  if (isRecord(raw.subagents)) {
    const sa = raw.subagents;
    if (!Array.isArray(sa.agents)) return null;
    const dir = isRecord(sa.dir) && isNum(sa.dir.count) && isNum(sa.dir.maxMtimeMs) && isNum(sa.dir.totalSize)
      ? { count: sa.dir.count, maxMtimeMs: sa.dir.maxMtimeMs, totalSize: sa.dir.totalSize }
      : null;
    const agents: AgentEntry[] = [];
    for (const a of sa.agents) {
      const agent = readAgent(a);
      if (!agent) return null;
      agents.push(agent);
    }
    subagents = { dir, agents };
  }
  return { state, ino: raw.ino, head: raw.head, tail: raw.tail, subagents };
}

function checkpointPath(cacheDir: string, resolvedTranscript: string): string {
  return join(cacheDir, createHash('sha256').update(resolvedTranscript).digest('hex').slice(0, 32) + '.json');
}

export function loadCheckpoint(cacheDir: string, resolvedTranscript: string): Checkpoint | null {
  try {
    if (!dirIsTrusted(cacheDir)) return null;
    const path = checkpointPath(cacheDir, resolvedTranscript);
    const st = lstatSync(path);
    if (!st.isFile() || st.isSymbolicLink() || st.size > MAX_CHECKPOINT_BYTES) return null;
    return deserializeCheckpoint(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return null;
  }
}

function prune(cacheDir: string): void {
  try {
    const all = readdirSync(cacheDir);
    for (const f of all) {
      if (!f.endsWith('.tmp')) continue;
      try {
        if (Date.now() - statSync(join(cacheDir, f)).mtimeMs > STALE_TMP_MS) unlinkSync(join(cacheDir, f));
      } catch { /* concurrent writer finished */ }
    }
    const files = all
      .filter(f => f.endsWith('.json'))
      .map(f => ({ f, m: statSync(join(cacheDir, f)).mtimeMs }));
    if (files.length <= MAX_CHECKPOINT_FILES) return;
    files.sort((a, b) => a.m - b.m);
    for (const { f } of files.slice(0, files.length - MAX_CHECKPOINT_FILES)) {
      try { unlinkSync(join(cacheDir, f)); } catch { /* concurrent prune */ }
    }
  } catch { /* best effort */ }
}

export function saveCheckpoint(cacheDir: string, resolvedTranscript: string, serialized: string): void {
  // A checkpoint over the load cap would be rewritten every tick and never read.
  const bytes = Buffer.byteLength(serialized);
  if (bytes > MAX_CHECKPOINT_BYTES) {
    log(`warn — checkpoint too large to save (${bytes} > ${MAX_CHECKPOINT_BYTES} bytes), every refresh will re-parse the transcript`);
    return;
  }
  let tmp: string | null = null;
  try {
    mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
    if (!dirIsTrusted(cacheDir)) return;
    const path = checkpointPath(cacheDir, resolvedTranscript);
    tmp = `${path}.${randomBytes(8).toString('hex')}.tmp`;
    const fd = openSync(tmp, 'wx', 0o600);
    try {
      writeSync(fd, serialized);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, path);
    tmp = null;
    prune(cacheDir);
  } catch {
    /* checkpoint is best effort; the next tick just parses more */
  } finally {
    if (tmp) { try { unlinkSync(tmp); } catch { /* already gone */ } }
  }
}
