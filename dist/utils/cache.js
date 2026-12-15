import { readFileSync, statSync, unlinkSync, openSync, writeSync, closeSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { userInfo } from 'node:os';
import { dirIsTrusted } from './trusted-dir.js';
import { debug } from './debug.js';
const log = debug('cache');
function getUid() {
    if (process.getuid)
        return String(process.getuid());
    try {
        return userInfo().username ?? 'default';
    }
    catch {
        return 'default';
    }
}
function cacheDirPath(dir) {
    return join(dir, `lumira-${getUid()}`);
}
function ensureCacheDir(dir) {
    const cacheDir = cacheDirPath(dir);
    mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
    if (!dirIsTrusted(cacheDir)) {
        log(`cache dir ${cacheDir} is not private to this user, caching is off`);
        throw new Error('cache directory is not private to this user');
    }
    return cacheDir;
}
export function readTtlCache(key, dir, ttlMs = 5000) {
    const cacheDir = cacheDirPath(dir);
    const filePath = join(cacheDir, `${key}.json`);
    try {
        if (!dirIsTrusted(cacheDir)) {
            log(`cache dir ${cacheDir} is not private to this user, ignoring it`);
            return null;
        }
        const stat = statSync(filePath);
        if (Date.now() - stat.mtimeMs > ttlMs)
            return null;
        return JSON.parse(readFileSync(filePath, 'utf8'));
    }
    catch {
        return null;
    }
}
export function writeTtlCache(key, data, dir) {
    try {
        const cacheDir = ensureCacheDir(dir);
        const filePath = join(cacheDir, `${key}.json`);
        // Remove existing file first (prevents symlink following)
        try {
            unlinkSync(filePath);
        }
        catch { }
        // Write with exclusive flag
        const fd = openSync(filePath, 'wx', 0o600);
        writeSync(fd, JSON.stringify(data));
        closeSync(fd);
    }
    catch { }
}
export function isMtimeFresh(filePath, cached) {
    try {
        const stat = statSync(filePath);
        return stat.mtimeMs === cached.mtime && stat.size === cached.size;
    }
    catch {
        return false;
    }
}
export function getMtimeState(filePath) {
    try {
        const stat = statSync(filePath);
        return { mtime: stat.mtimeMs, size: stat.size };
    }
    catch {
        return null;
    }
}
//# sourceMappingURL=cache.js.map