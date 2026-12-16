import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  InMemoryRedis,
  __readRedisDefaultsForTesting,
  __resetRedisSingleton,
  __setRedisForTesting,
  __setRedisModuleLoaderForTesting,
  __setRedisUrlReaderForTesting,
  getRedis,
} from "./redis";

describe("InMemoryRedis", () => {
  let r: InMemoryRedis;

  beforeEach(() => {
    r = new InMemoryRedis();
  });

  it("get/set without TTL persists indefinitely", async () => {
    await r.set("k", "v");
    expect(await r.get("k")).toBe("v");
    expect(await r.ttl("k")).toBe(-1);
  });

  it("set with EX expires after the window", async () => {
    vi.useFakeTimers();
    try {
      await r.set("k", "v", "EX", 5);
      expect(await r.get("k")).toBe("v");
      expect(await r.ttl("k")).toBeGreaterThan(0);
      vi.advanceTimersByTime(6_000);
      expect(await r.get("k")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("set with PX uses millisecond expiry", async () => {
    vi.useFakeTimers();
    try {
      await r.set("k", "v", "PX", 5);
      expect(await r.get("k")).toBe("v");
      vi.advanceTimersByTime(6);
      expect(await r.get("k")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("set NX refuses to overwrite", async () => {
    expect(await r.set("k", "v1", "EX", 60, "NX")).toBe("OK");
    expect(await r.set("k", "v2", "EX", 60, "NX")).toBeNull();
    expect(await r.get("k")).toBe("v1");
  });

  it("incr starts from 0 and increments", async () => {
    expect(await r.incr("c")).toBe(1);
    expect(await r.incr("c")).toBe(2);
  });

  it("ttl returns -2 for missing keys and -1 for no-expiry keys", async () => {
    expect(await r.ttl("missing")).toBe(-2);
    await r.set("k", "v");
    expect(await r.ttl("k")).toBe(-1);
  });

  it("expire updates TTL on existing keys only", async () => {
    expect(await r.expire("missing", 10)).toBe(0);
    await r.set("k", "v");
    expect(await r.expire("k", 10)).toBe(1);
    expect(await r.ttl("k")).toBeGreaterThan(0);
  });

  it("zadd / zcount / zremrangebyscore implement the sliding-window math", async () => {
    expect(await r.zcount("missing", 0, 1)).toBe(0);
    expect(await r.zremrangebyscore("missing", 0, 1)).toBe(0);
    await r.zadd("z", 100, "a");
    await r.zadd("z", 200, "b");
    await r.zadd("z", 300, "c");
    expect(await r.zadd("z", 301, "c")).toBe(0);
    expect(await r.zcount("z", 0, 250)).toBe(2);
    expect(await r.zcount("z", "-inf", "+inf")).toBe(3);
    expect(await r.zremrangebyscore("z", 0, 150)).toBe(1);
    expect(await r.zcard("z")).toBe(2);
    expect(await r.zcount("z", "(199", "invalid")).toBe(2);
  });

  it("del removes both kv and zset entries", async () => {
    await r.set("k", "v");
    await r.zadd("z", 1, "m");
    expect(await r.del("k", "z")).toBe(2);
    expect(await r.get("k")).toBeNull();
    expect(await r.zcard("z")).toBe(0);
  });

  it("executes the atomic bounded-increment script without exceeding its limit", async () => {
    const script = "-- PREPKIT_BOUNDED_INCREMENT";
    expect(await r.eval(script, 1, "quota", 2, 60)).toBe(1);
    expect(await r.eval(script, 1, "quota", 2, 60)).toBe(2);
    expect(await r.eval(script, 1, "quota", 2, 60)).toBe(-1);
    expect(await r.get("quota")).toBe("2");
    expect(await r.ttl("quota")).toBeGreaterThan(0);
  });

  it("rejects unsupported in-memory Lua scripts", async () => {
    await expect(r.eval("return 1", 0)).rejects.toThrow(
      "only supports the bounded-increment script",
    );
    await expect(
      r.eval("-- PREPKIT_BOUNDED_INCREMENT", 2, "a", "b", 1, 60),
    ).rejects.toThrow("only supports the bounded-increment script");
  });

  it("quit clears state", async () => {
    await r.set("k", "v");
    await r.zadd("z", 1, "m");
    await r.quit();
    expect(await r.get("k")).toBeNull();
    expect(await r.zcard("z")).toBe(0);
  });
});

describe("getRedis", () => {
  beforeEach(() => {
    __resetRedisSingleton();
  });

  afterEach(() => {
    __resetRedisSingleton();
    delete process.env.REDIS_URL;
  });

  it("returns an in-memory client when REDIS_URL is unset", () => {
    delete process.env.REDIS_URL;
    const c = getRedis();
    expect(c).toBeInstanceOf(InMemoryRedis);
  });

  it("reads the installed production dependency without connecting", () => {
    delete process.env.REDIS_URL;
    const defaults = __readRedisDefaultsForTesting();
    expect(defaults.module).toBeTruthy();
    expect(defaults.url).toBeUndefined();
  });

  it("warns once about an unset URL outside tests", () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("NODE_ENV", "development");
    try {
      expect(getRedis()).toBeInstanceOf(InMemoryRedis);
      expect(getRedis()).toBeInstanceOf(InMemoryRedis);
      expect(warning).toHaveBeenCalledTimes(1);
    } finally {
      warning.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it("constructs configured clients from default and direct module exports", () => {
    class FakeRedis extends InMemoryRedis {
      constructor(
        readonly url: string,
        readonly options?: Record<string, unknown>,
      ) {
        super();
      }
    }
    vi.stubEnv("REDIS_URL", "redis://fixture.invalid:6379");
    __setRedisUrlReaderForTesting(() => "redis://fixture.invalid:6379");
    __setRedisModuleLoaderForTesting(() => ({ default: FakeRedis }));
    const fromDefault = getRedis() as FakeRedis;
    expect(fromDefault.url).toBe(process.env.REDIS_URL);
    expect(fromDefault.options).toMatchObject({ maxRetriesPerRequest: 3 });

    __resetRedisSingleton();
    __setRedisUrlReaderForTesting(() => "redis://fixture.invalid:6379");
    __setRedisModuleLoaderForTesting(() => FakeRedis);
    expect(getRedis()).toBeInstanceOf(FakeRedis);
  });

  it("falls back and warns once when the configured module cannot load", () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("REDIS_URL", "redis://fixture.invalid:6379");
    __setRedisUrlReaderForTesting(() => "redis://fixture.invalid:6379");
    __setRedisModuleLoaderForTesting(() => {
      throw new Error("module unavailable");
    });
    expect(getRedis()).toBeInstanceOf(InMemoryRedis);
    expect(warning).toHaveBeenCalledOnce();
    warning.mockRestore();
  });

  it("returns the same singleton on repeat calls", () => {
    delete process.env.REDIS_URL;
    expect(getRedis()).toBe(getRedis());
  });

  it("__setRedisForTesting replaces the singleton atomically", () => {
    const custom = new InMemoryRedis();
    __setRedisForTesting(custom);
    expect(getRedis()).toBe(custom);
  });
});
