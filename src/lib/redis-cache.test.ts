import { beforeEach, describe, expect, it, vi } from "vitest";

import { InMemoryRedis } from "./redis";
import { cached, hashInput, invalidateCached } from "./redis-cache";

describe("hashInput", () => {
  it("produces identical hashes for equal objects regardless of key order", () => {
    const a = { x: 1, y: { z: 2, w: 3 } };
    const b = { y: { w: 3, z: 2 }, x: 1 };
    expect(hashInput(a)).toBe(hashInput(b));
  });

  it("produces different hashes for different values", () => {
    expect(hashInput({ x: 1 })).not.toBe(hashInput({ x: 2 }));
  });

  it("keeps key length bounded (≤ 32 chars)", () => {
    expect(hashInput({ a: 1 }).length).toBeLessThanOrEqual(32);
  });
});

describe("cached", () => {
  let r: InMemoryRedis;
  beforeEach(() => {
    r = new InMemoryRedis();
  });

  it("returns identical output on a hit and only loads once", async () => {
    const loader = vi.fn(async () => ({ value: 42 }));
    const a = await cached({ id: "x" }, loader, {
      namespace: "preview",
      ttlSeconds: 60,
      redis: r,
    });
    const b = await cached({ id: "x" }, loader, {
      namespace: "preview",
      ttlSeconds: 60,
      redis: r,
    });
    expect(a).toEqual(b);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("recomputes after TTL expiry", async () => {
    vi.useFakeTimers();
    try {
      let n = 0;
      const loader = vi.fn(async () => ({ n: ++n }));
      const first = await cached({ id: "x" }, loader, {
        namespace: "preview",
        ttlSeconds: 1,
        redis: r,
      });
      vi.advanceTimersByTime(2_000);
      const second = await cached({ id: "x" }, loader, {
        namespace: "preview",
        ttlSeconds: 1,
        redis: r,
      });
      expect(first.n).toBe(1);
      expect(second.n).toBe(2);
      expect(loader).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("invalidateCached drops the entry so the next call reloads", async () => {
    const loader = vi.fn(async () => ({ v: Math.random() }));
    await cached({ id: "x" }, loader, {
      namespace: "tax",
      ttlSeconds: 60,
      redis: r,
    });
    await invalidateCached({ id: "x" }, "tax", r);
    await cached({ id: "x" }, loader, {
      namespace: "tax",
      ttlSeconds: 60,
      redis: r,
    });
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("does not cache null returns", async () => {
    let n = 0;
    const loader = vi.fn(async () => (++n === 1 ? null : { ok: true }));
    const first = await cached({ id: "x" }, loader, {
      namespace: "tax",
      ttlSeconds: 60,
      redis: r,
    });
    const second = await cached({ id: "x" }, loader, {
      namespace: "tax",
      ttlSeconds: 60,
      redis: r,
    });
    expect(first).toBeNull();
    expect(second).toEqual({ ok: true });
    expect(loader).toHaveBeenCalledTimes(2);
  });
});
