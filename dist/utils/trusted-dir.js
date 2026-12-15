import { lstatSync } from 'node:fs';
/**
 * A cache directory is only used when it is a real directory (not a symlink)
 * owned by the current user and not writable by group or others. Cache files
 * live under a predictable name in a shared temp dir, so anything else could
 * be pre-created by another local user to feed us data or redirect writes.
 */
export function dirIsTrusted(dir) {
    try {
        const st = lstatSync(dir);
        if (!st.isDirectory() || st.isSymbolicLink())
            return false;
        if (typeof process.getuid === 'function' && st.uid !== process.getuid())
            return false;
        if (process.platform !== 'win32' && (st.mode & 0o022) !== 0)
            return false;
        return true;
    }
    catch {
        return false;
    }
}
//# sourceMappingURL=trusted-dir.js.map