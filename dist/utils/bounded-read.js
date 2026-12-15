import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
export const MAX_READ_BYTES = 256 * 1024;
/**
 * Read a small text file that lives somewhere the user does not control
 * (a repo's .mcp.json, .planning/STATE.md). Plain readFileSync follows a
 * symlink to /dev/zero until memory runs out and blocks forever on a FIFO,
 * which freezes the statusline. O_NONBLOCK keeps open() from waiting for a
 * FIFO writer; fstat on the descriptor (not the path) rejects anything that
 * is not a regular file without a check-then-open race. A file over the cap
 * is refused rather than cut: a prefix of a JSON file is just malformed.
 */
export function readBoundedText(path, maxBytes = MAX_READ_BYTES) {
    const fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    try {
        const st = fstatSync(fd);
        if (!st.isFile())
            throw new Error(`${path} is not a regular file`);
        if (st.size > maxBytes)
            throw new Error(`${path} is too large (${st.size} > ${maxBytes} bytes)`);
        const buf = Buffer.alloc(st.size);
        let len = 0;
        while (len < st.size) {
            const n = readSync(fd, buf, len, st.size - len, null);
            if (n <= 0)
                break;
            len += n;
        }
        return buf.toString('utf8', 0, len);
    }
    finally {
        closeSync(fd);
    }
}
//# sourceMappingURL=bounded-read.js.map