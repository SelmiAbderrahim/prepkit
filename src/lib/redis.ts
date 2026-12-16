import "server-only";

/**
 * Redis access.
 *
 * The application depends on the small `RedisLike` interface below, not on
 * ioredis. Environments with `REDIS_URL` use the ioredis client; tests and a
 * local run without it use the in-memory client, which implements the same
 * subset of commands.
 *
 * Every key carries a namespace prefix and a TTL: `rl:*` holds sliding-window
 * rate-limit buckets and `cache:*` holds read caches.
 */

const TTL_SENTINEL = Number.MAX_SAFE_INTEGER;

/**
 * Minimal Redis surface we actually use across the app. Sticks to the
 * commands ioredis implements with the same signatures, so production
 * is a thin pass-through wrapper.
 */
export interface RedisLike {
  get(key: string): Promise<string | null>;
  set(
    key: string,
    value: string,
    mode?: "EX" | "PX",
    ttl?: number,
    nx?: "NX",
  ): Promise<"OK" | null>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
  del(...keys: string[]): Promise<number>;
  ttl(key: string): Promise<number>;
  /** Sorted-set add with score (used for sliding-window rate limiting). */
  zadd(key: string, score: number, member: string): Promise<number>;
  /** Remove entries scored in [min, max] (used to expire old window entries). */
  zremrangebyscore(
    key: string,
    min: number | string,
    max: number | string,
  ): Promise<number>;
  /** Count of entries scored in [min, max]. */
  zcount(
    key: string,
    min: number | string,
    max: number | string,
  ): Promise<number>;
  zcard(key: string): Promise<number>;
  /** Execute an atomic Lua operation (used for bounded quota increments). */
  eval(
    script: string,
    numberOfKeys: number,
    ...args: Array<string | number>
  ): Promise<unknown>;
  /** Lifecycle — only meaningful on real ioredis. */
  quit(): Promise<unknown>;
}

interface MemEntry {
  value: string;
  expiresAt: number;
}

/**
 * In-memory Redis stand-in. Used in tests, and in dev when `REDIS_URL`
 * is unset. Implements just the commands `RedisLike` exposes; not a
 * drop-in for general Redis usage.
 *
 * Exported so tests can `new InMemoryRedis()` and stuff one into
 * `__setRedisForTesting` to assert exact state.
 */
export class InMemoryRedis implements RedisLike {
  #kv = new Map<string, MemEntry>();
  #zsets = new Map<string, Map<string, number>>();

  #now(): number {
    return Date.now();
  }

  #sweep(): void {
    const now = this.#now();
    for (const [k, v] of this.#kv) {
      if (v.expiresAt <= now) this.#kv.delete(k);
    }
  }

  async get(key: string): Promise<string | null> {
    this.#sweep();
    return this.#kv.get(key)?.value ?? null;
  }

  async set(
    key: string,
    value: string,
    mode?: "EX" | "PX",
    ttl?: number,
    nx?: "NX",
  ): Promise<"OK" | null> {
    this.#sweep();
    if (nx === "NX" && this.#kv.has(key)) return null;
    const expiresAt =
      mode && ttl
        ? this.#now() + (mode === "EX" ? ttl * 1000 : ttl)
        : TTL_SENTINEL;
    this.#kv.set(key, { value, expiresAt });
    return "OK";
  }

  async incr(key: string): Promise<number> {
    this.#sweep();
    const prior = Number(this.#kv.get(key)?.value ?? "0");
    const next = prior + 1;
    const expiresAt = this.#kv.get(key)?.expiresAt ?? TTL_SENTINEL;
    this.#kv.set(key, { value: String(next), expiresAt });
    return next;
  }

  async expire(key: string, seconds: number): Promise<number> {
    this.#sweep();
    const entry = this.#kv.get(key);
    if (!entry) return 0;
    entry.expiresAt = this.#now() + seconds * 1000;
    return 1;
  }

  async del(...keys: string[]): Promise<number> {
    let n = 0;
    for (const k of keys) {
      if (this.#kv.delete(k)) n += 1;
      if (this.#zsets.delete(k)) n += 1;
    }
    return n;
  }

  async ttl(key: string): Promise<number> {
    this.#sweep();
    const entry = this.#kv.get(key);
    if (!entry) return -2;
    if (entry.expiresAt === TTL_SENTINEL) return -1;
    return Math.max(0, Math.floor((entry.expiresAt - this.#now()) / 1000));
  }

  async zadd(key: string, score: number, member: string): Promise<number> {
    const set = this.#zsets.get(key) ?? new Map<string, number>();
    const isNew = !set.has(member);
    set.set(member, score);
    this.#zsets.set(key, set);
    return isNew ? 1 : 0;
  }

  async zremrangebyscore(
    key: string,
    min: number | string,
    max: number | string,
  ): Promise<number> {
    const set = this.#zsets.get(key);
    if (!set) return 0;
    const [lo, hi] = [
      parseBound(min, Number.NEGATIVE_INFINITY),
      parseBound(max, Number.POSITIVE_INFINITY),
    ];
    let removed = 0;
    for (const [m, s] of set) {
      if (s >= lo && s <= hi) {
        set.delete(m);
        removed += 1;
      }
    }
    return removed;
  }

  async zcount(
    key: string,
    min: number | string,
    max: number | string,
  ): Promise<number> {
    const set = this.#zsets.get(key);
    if (!set) return 0;
    const [lo, hi] = [
      parseBound(min, Number.NEGATIVE_INFINITY),
      parseBound(max, Number.POSITIVE_INFINITY),
    ];
    let count = 0;
    for (const s of set.values()) {
      if (s >= lo && s <= hi) count += 1;
    }
    return count;
  }

  async zcard(key: string): Promise<number> {
    return this.#zsets.get(key)?.size ?? 0;
  }

  async eval(
    script: string,
    numberOfKeys: number,
    ...args: Array<string | number>
  ): Promise<unknown> {
    if (numberOfKeys === 1 && script.includes("PREPKIT_SLIDING_WINDOW")) {
      // Mirrors the Lua body in `src/lib/rate-limit.ts`. No `await` between
      // the steps, so it is as atomic here as the script is inside Redis.
      const key = String(args[0]);
      const [now, windowMs, limit] = [1, 2, 3].map((i) => Number(args[i]));
      const member = String(args[4]);
      const windowStart = (now as number) - (windowMs as number);
      const set = this.#zsets.get(key) ?? new Map<string, number>();
      for (const [m, score] of set) if (score < windowStart) set.delete(m);
      let current = 0;
      for (const score of set.values()) if (score >= windowStart) current += 1;
      if (current >= (limit as number)) return -1;
      set.set(member, now as number);
      this.#zsets.set(key, set);
      return current;
    }
    if (numberOfKeys !== 1 || !script.includes("PREPKIT_BOUNDED_INCREMENT")) {
      throw new Error(
        "InMemoryRedis only supports the bounded-increment script and the sliding-window script",
      );
    }
    this.#sweep();
    const key = String(args[0]);
    const limit = Number(args[1]);
    const ttlSeconds = Number(args[2]);
    const current = Number(this.#kv.get(key)?.value ?? "0");
    if (current >= limit) return -1;
    const next = current + 1;
    this.#kv.set(key, {
      value: String(next),
      expiresAt: this.#now() + ttlSeconds * 1000,
    });
    return next;
  }

  async quit(): Promise<"OK"> {
    this.#kv.clear();
    this.#zsets.clear();
    return "OK";
  }
}

function parseBound(v: number | string, fallback: number): number {
  if (typeof v === "number") return v;
  if (v === "-inf") return Number.NEGATIVE_INFINITY;
  if (v === "+inf" || v === "inf") return Number.POSITIVE_INFINITY;
  const exclusive = v.startsWith("(");
  const n = Number(exclusive ? v.slice(1) : v);
  return Number.isFinite(n) ? n : fallback;
}

let _client: RedisLike | null = null;
let _warned = false;
function loadRedisModule(): unknown {
  return require("ioredis");
}
function readRedisUrl(): string | undefined {
  return process.env.REDIS_URL;
}
let _loadRedisModule = loadRedisModule;
let _readRedisUrl = readRedisUrl;

/**
 * Resolve the singleton Redis client. The first call may attempt to
 * dynamically import ioredis; subsequent calls return the cached one.
 *
 * Tests should use `__setRedisForTesting` instead so each test file can
 * own its state without process-wide contamination.
 */
export function getRedis(): RedisLike {
  if (_client) return _client;
  const url = _readRedisUrl();
  if (!url) {
    if (!_warned && process.env.NODE_ENV !== "test") {
      console.warn(
        "[redis] REDIS_URL is unset; using in-memory client (single-process only).",
      );
      _warned = true;
    }
    _client = new InMemoryRedis();
    return _client;
  }

  // Lazy load ioredis. Falls back to in-memory if the package isn't
  // installed in this environment (e.g. fresh checkout without `pnpm i`).
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = _loadRedisModule() as { default?: unknown };
    const IORedis = (mod?.default ?? mod) as new (
      url: string,
      opts?: Record<string, unknown>,
    ) => RedisLike;
    _client = new IORedis(url, {
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
      lazyConnect: false,
    });
    return _client;
  } catch {
    if (!_warned) {
      console.warn(
        "[redis] ioredis not installed; falling back to in-memory client.",
      );
      _warned = true;
    }
    _client = new InMemoryRedis();
    return _client;
  }
}

/** Test seam — replace the singleton with a freshly-created in-memory client. */
export function __setRedisForTesting(client: RedisLike | null): void {
  _client = client;
  _warned = false;
}

/** Test seam — reset the lazy singleton without replacing it. */
export function __resetRedisSingleton(): void {
  _client = null;
  _warned = false;
  _loadRedisModule = loadRedisModule;
  _readRedisUrl = readRedisUrl;
}

/** Test seam for deterministic coverage of optional dependency loading. */
export function __setRedisModuleLoaderForTesting(loader: () => unknown): void {
  _loadRedisModule = loader;
}

/** Test seam for environments that compile process.env reads statically. */
export function __setRedisUrlReaderForTesting(
  reader: () => string | undefined,
): void {
  _readRedisUrl = reader;
}

/** Exercise the production dependency readers without opening a connection. */
export function __readRedisDefaultsForTesting(): {
  module: unknown;
  url: string | undefined;
} {
  return { module: loadRedisModule(), url: readRedisUrl() };
}
