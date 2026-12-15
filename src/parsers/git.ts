import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { readTtlCache, writeTtlCache } from '../utils/cache.js';
import { safeExec, type ExecOptions } from '../utils/exec.js';
import type { GitStatus } from '../types.js';
import { EMPTY_GIT } from '../types.js';
import { sanitizeTermString } from '../normalize.js';

type ExecFn = (cmd: string, args: string[], opts?: ExecOptions) => Promise<string>;
const GIT_CACHE_TTL = 15000;

function cacheKey(cwd: string): string {
  return 'git-' + createHash('md5').update(cwd).digest('hex');
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

function validCached(v: GitStatus | null): GitStatus | null {
  if (!v || typeof v.branch !== 'string') return null;
  for (const k of ['staged', 'modified', 'untracked'] as const) {
    if (!isCount(v[k])) return null;
  }
  return { ...v, branch: sanitizeTermString(v.branch) };
}

export async function parseGitStatus(cwd: string, exec: ExecFn = safeExec): Promise<GitStatus> {
  const key = cacheKey(cwd);
  const cached = validCached(readTtlCache<GitStatus>(key, tmpdir(), GIT_CACHE_TTL));
  if (cached) return cached;

  const rawBranch = await exec('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd, timeoutMs: 2000 });
  if (!rawBranch) return EMPTY_GIT;
  const branch = sanitizeTermString(rawBranch);

  const result: GitStatus = { branch, staged: 0, modified: 0, untracked: 0 };
  const status = await exec('git', ['status', '--porcelain'], { cwd, timeoutMs: 2000 });
  if (status) {
    const lines = status.split('\n').filter(Boolean);
    const UNMERGED = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU']);
    result.staged = lines.filter(l => l[0] !== ' ' && l[0] !== '?' && !UNMERGED.has(l.slice(0, 2))).length;
    // modified: worktree changes (col 1 = M or D)
    result.modified = lines.filter(l => l[1] === 'M' || l[1] === 'D').length;
    result.untracked = lines.filter(l => l.startsWith('??')).length;
  }

  writeTtlCache(key, result, tmpdir());
  return result;
}
