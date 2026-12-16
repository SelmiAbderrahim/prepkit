import "server-only";

import { createHash } from "node:crypto";

import { type RedisLike, getRedis } from "./redis";

/**
 * Generic cache-aside wrapper backed by Redis.
 *
 * Strategy:
 *   1. Compute a stable cache key (`<namespace>:<hash>`).
 *   2. GET — return the parsed value on hit.
 *   3. Miss → run the loader, JSON-stringify the result, SETEX with the
 *      caller's TTL. The next call hits.
 *
 * Callers MUST treat the loader as the source of truth. If it throws,
 * we propagate — caching only kicks in on successful loads. We never
 * cache `undefined` or `null` (use a sentinel inside your value type
 * if you need negative caching).
 */

export type CacheOpts = {
  namespace: string;
  /** TTL in seconds. */
  ttlSeconds: number;
  redis?: RedisLike;
};

/** Hash an arbitrary input into a short, URL-safe cache key suffix. */
export function hashInput(input: unknown): string {
  const canonical = JSON.stringify(input, sortKeys);
  return createHash("sha256")
    .update(canonical)
    .digest("base64url")
    .slice(0, 32);
}

function sortKeys(_k: string, v: unknown): unknown {
  if (v && typeof v === "object" && !Array.isArray(v)) {
    const obj = v as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(obj).sort()) sorted[k] = obj[k];
    return sorted;
  }
  return v;
}

/**
 * Cache-aside: GET on hit, loader+SETEX on miss. Never caches falsy.
 */
export async function cached<T>(
  keyInput: unknown,
  loader: () => Promise<T>,
  opts: CacheOpts,
): Promise<T> {
  const r = opts.redis ?? getRedis();
  const key = `cache:${opts.namespace}:${hashInput(keyInput)}`;
  try {
    const hit = await r.get(key);
    if (hit !== null) {
      try {
        return JSON.parse(hit) as T;
      } catch {
        // Corrupt cache value — fall through to loader.
      }
    }
  } catch {
    // Redis read failed — treat as a miss; we always have the loader.
  }
  const fresh = await loader();
  if (fresh != null) {
    try {
      await r.set(key, JSON.stringify(fresh), "EX", opts.ttlSeconds);
    } catch {
      // Best-effort. Returning the fresh value is correct regardless.
    }
  }
  return fresh;
}

/** Drop a specific cache entry. */
export async function invalidateCached(
  keyInput: unknown,
  namespace: string,
  redis?: RedisLike,
): Promise<void> {
  const r = redis ?? getRedis();
  await r.del(`cache:${namespace}:${hashInput(keyInput)}`).catch(() => {});
}
