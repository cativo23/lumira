import { readTtlCache, writeTtlCache } from '../utils/cache.js';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
const SPEED_CACHE_TTL = 2000;
function speedKey(sessionId) {
    if (!sessionId)
        return 'speed';
    return 'speed-' + createHash('sha1').update(sessionId).digest('hex').slice(0, 16);
}
export function getTokenSpeed(contextWindow, cacheDir = tmpdir(), sessionId) {
    const cu = contextWindow?.current_usage;
    const outputTokens = typeof cu === "number" ? cu : cu?.output_tokens;
    if (typeof outputTokens !== 'number' || !Number.isFinite(outputTokens))
        return null;
    const now = Date.now();
    const key = speedKey(sessionId);
    const previous = readTtlCache(key, cacheDir, SPEED_CACHE_TTL);
    let speed = null;
    if (previous && outputTokens >= previous.outputTokens) {
        const deltaTokens = outputTokens - previous.outputTokens;
        const deltaMs = now - previous.timestamp;
        if (deltaTokens > 0 && deltaMs > 0 && deltaMs <= SPEED_CACHE_TTL) {
            speed = Math.round(deltaTokens / (deltaMs / 1000));
        }
    }
    writeTtlCache(key, { outputTokens, timestamp: now }, cacheDir);
    return speed;
}
//# sourceMappingURL=token-speed.js.map