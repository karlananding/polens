import "server-only";

/**
 * In-memory sliding-window rate limiter keyed by client IP.
 *
 * State lives in one server instance's memory, so on Vercel each fluid
 * instance keeps its own counters. That's an acceptable backstop for a
 * portfolio demo; for strict global limits swap in Upstash Redis
 * (`@upstash/ratelimit`) behind the same `checkRateLimit` signature.
 */

interface Window {
  max: number;
  ms: number;
}

/** Burst limit and a daily cap: PDF extraction is the only paid call. */
export const LIMITS: Window[] = [
  { max: Number(process.env.RATE_LIMIT_PER_MINUTE) || 5, ms: 60_000 },
  { max: Number(process.env.RATE_LIMIT_PER_DAY) || 40, ms: 86_400_000 },
];

const MAX_TRACKED_KEYS = 10_000;
const hits = new Map<string, number[]>();
let lastSweep = Date.now();

function sweep(now: number) {
  if (now - lastSweep < 60_000 && hits.size < MAX_TRACKED_KEYS) return;
  lastSweep = now;
  const longest = Math.max(...LIMITS.map((l) => l.ms));
  for (const [key, list] of hits) {
    const newest = list[list.length - 1];
    if (newest === undefined || now - newest >= longest) hits.delete(key);
  }
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfter: number;
}

export function checkRateLimit(key: string, now = Date.now()): RateLimitResult {
  sweep(now);
  const longest = Math.max(...LIMITS.map((l) => l.ms));
  const list = (hits.get(key) ?? []).filter((t) => t > now - longest);

  for (const { max, ms } of LIMITS) {
    const inWindow = list.filter((t) => t > now - ms);
    if (inWindow.length >= max) {
      hits.set(key, list);
      const retryAfter = Math.max(1, Math.ceil((inWindow[0] + ms - now) / 1000));
      return { allowed: false, limit: max, remaining: 0, retryAfter };
    }
  }

  list.push(now);
  hits.set(key, list);
  const burst = LIMITS[0];
  return { allowed: true, limit: burst.max, remaining: burst.max - list.filter((t) => t > now - burst.ms).length, retryAfter: 0 };
}
