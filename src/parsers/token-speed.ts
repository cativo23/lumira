import { readTtlCache, writeTtlCache } from '../utils/cache.js';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';

const SPEED_CACHE_TTL = 2000;
interface SpeedCache { outputTokens: number; timestamp: number; }
// current_usage shape: Claude Code 2.1.x sends an object with input/output/cache fields,
// older Claude versions sent {output_tokens: number}, Qwen sends a plain number (20369).
// We only need output_tokens here for token speed; ignore the rest.
interface ContextWindow { used_percentage: number; remaining_percentage: number; current_usage?: number | { output_tokens?: number }; }

function speedKey(sessionId: string | undefined): string {
  if (!sessionId) return 'speed';
  return 'speed-' + createHash('sha1').update(sessionId).digest('hex').slice(0, 16);
}

export function getTokenSpeed(contextWindow: ContextWindow, cacheDir: string = tmpdir(), sessionId?: string): number | null {
  const cu = contextWindow?.current_usage;
  const outputTokens = typeof cu === "number" ? cu : cu?.output_tokens;
  if (typeof outputTokens !== 'number' || !Number.isFinite(outputTokens)) return null;

  const now = Date.now();
  const key = speedKey(sessionId);
  const previous = readTtlCache<SpeedCache>(key, cacheDir, SPEED_CACHE_TTL);

  let speed: number | null = null;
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
