import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { env } from "./env";
import {
  DEFAULT_TRUSTED_PROXY_HOPS,
  check,
  clientIpFromHeaders,
} from "./rate-limit";
import { InMemoryRedis } from "./redis";

/**
 * The limiter reads its switches through the validated `env` object, so the
 * tests mutate that object (env validation is skipped under vitest, which
 * makes it a plain record) and restore it afterwards.
 */
const ENV_KEYS = [
  "RATE_LIMIT_DISABLED",
  "NODE_ENV",
  "TRUSTED_PROXY_HOPS",
] as const;

function withEnv(patch: Partial<Record<(typeof ENV_KEYS)[number], unknown>>) {
  const before = Object.fromEntries(ENV_KEYS.map((k) => [k, env[k]]));
  Object.assign(env, patch);
  return () => Object.assign(env, before);
}

describe("rate-limit check", () => {
  let r: InMemoryRedis;
  let now = 1_000_000;
  let restoreEnv = () => {};

  beforeEach(() => {
    r = new InMemoryRedis();
    now = 1_000_000;
    restoreEnv = withEnv({ RATE_LIMIT_DISABLED: undefined });
  });

  afterEach(() => {
    restoreEnv();
  });

  it("PK55-005 atomically allows up to `limit` requests and rejects the Nth+1", async () => {
    const cfg = { limit: 3, windowMs: 60_000 };
    for (let i = 0; i < 3; i++) {
      const res = await check("calc", "ip:1.2.3.4", cfg, {
        redis: r,
        now: () => now,
      });
      expect(res.ok).toBe(true);
      expect(res.remaining).toBe(2 - i);
    }
    const blocked = await check("calc", "ip:1.2.3.4", cfg, {
      redis: r,
      now: () => now,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterMs).toBe(60_000);
  });

  it("resets the bucket once the window slides past", async () => {
    const cfg = { limit: 2, windowMs: 1_000 };
    await check("calc", "ip:1", cfg, { redis: r, now: () => now });
    await check("calc", "ip:1", cfg, { redis: r, now: () => now });
    const blocked = await check("calc", "ip:1", cfg, {
      redis: r,
      now: () => now,
    });
    expect(blocked.ok).toBe(false);

    now += 1_500;
    const after = await check("calc", "ip:1", cfg, {
      redis: r,
      now: () => now,
    });
    expect(after.ok).toBe(true);
  });

  it("per-IP and per-user buckets do NOT cross-contaminate", async () => {
    const cfg = { limit: 1, windowMs: 60_000 };
    expect(
      (await check("scope:ip", "1.1.1.1", cfg, { redis: r, now: () => now }))
        .ok,
    ).toBe(true);
    // Different scope string → independent bucket.
    expect(
      (await check("scope:user", "user-a", cfg, { redis: r, now: () => now }))
        .ok,
    ).toBe(true);
    // Same scope, different id → independent bucket.
    expect(
      (await check("scope:ip", "2.2.2.2", cfg, { redis: r, now: () => now }))
        .ok,
    ).toBe(true);
    // Same scope + id → blocked.
    expect(
      (await check("scope:ip", "1.1.1.1", cfg, { redis: r, now: () => now }))
        .ok,
    ).toBe(false);
  });

  it("honours RATE_LIMIT_DISABLED for dev/test bypass", async () => {
    Object.assign(env, {
      RATE_LIMIT_DISABLED: "true",
      NODE_ENV: "development",
    });
    const cfg = { limit: 1, windowMs: 60_000 };
    for (let i = 0; i < 10; i++) {
      const res = await check("calc", "ip:1", cfg, {
        redis: r,
        now: () => now,
      });
      expect(res.ok).toBe(true);
    }
  });

  it("IGNORES RATE_LIMIT_DISABLED in production", async () => {
    // A stray `RATE_LIMIT_DISABLED=true` on a prod deploy must not switch
    // off the limiter — the bucket still fills and rejects.
    Object.assign(env, {
      RATE_LIMIT_DISABLED: "true",
      NODE_ENV: "production",
    });
    const cfg = { limit: 1, windowMs: 60_000 };
    expect(
      (await check("calc", "ip:1", cfg, { redis: r, now: () => now })).ok,
    ).toBe(true);
    expect(
      (await check("calc", "ip:1", cfg, { redis: r, now: () => now })).ok,
    ).toBe(false);
  });
});

describe("clientIpFromHeaders", () => {
  let restoreEnv = () => {};

  afterEach(() => {
    restoreEnv();
  });

  it("prefers x-real-ip and ignores a spoofed left-most x-forwarded-for", () => {
    // Attacker sends `X-Forwarded-For: 1.2.3.4`; nginx appends the real peer
    // and overwrites X-Real-IP. The limiter key must be the trusted IP, never
    // the client-controlled left-most XFF value.
    const h = new Headers({
      "x-forwarded-for": "1.2.3.4, 10.0.0.1",
      "x-real-ip": "10.0.0.1",
    });
    expect(clientIpFromHeaders(h)).toBe("10.0.0.1");
  });

  it("uses the RIGHT-most x-forwarded-for hop when no x-real-ip is present", () => {
    // The proxy-appended entry is on the right; the left is attacker-supplied.
    const h = new Headers({ "x-forwarded-for": "9.9.9.9, 203.0.113.7" });
    expect(clientIpFromHeaders(h)).toBe("203.0.113.7");
  });

  it("skips one entry per configured trusted hop", () => {
    // Two proxies of ours: the outer appended the client, the inner appended
    // the outer. `9.9.9.9` is what the client claimed and must be ignored.
    const h = new Headers({
      "x-forwarded-for": "9.9.9.9, 203.0.113.7, 10.0.0.9",
      // X-Real-IP is set by the innermost proxy to the *previous proxy*, so
      // beyond one hop it is not the client and must not be used.
      "x-real-ip": "10.0.0.9",
    });
    expect(clientIpFromHeaders(h, { trustedProxyHops: 2 })).toBe("203.0.113.7");
  });

  it("returns null when no proxy is trusted (hops = 0)", () => {
    const h = new Headers({
      "x-forwarded-for": "9.9.9.9",
      "x-real-ip": "9.9.9.9",
    });
    expect(clientIpFromHeaders(h, { trustedProxyHops: 0 })).toBeNull();
  });

  it("returns null when the chain is shorter than the configured hops", () => {
    const h = new Headers({ "x-forwarded-for": "203.0.113.7" });
    expect(clientIpFromHeaders(h, { trustedProxyHops: 2 })).toBeNull();
  });

  it("ignores cf-connecting-ip / fly-client-ip (not our edge)", () => {
    expect(
      clientIpFromHeaders(
        new Headers({
          "cf-connecting-ip": "9.9.9.9",
          "fly-client-ip": "8.8.8.8",
        }),
      ),
    ).toBeNull();
  });

  it("accepts the IPv4-mapped address Node reports on a dual-stack socket", () => {
    // With no proxy in front, Next fills `x-forwarded-for` from
    // `socket.remoteAddress` (base-server: `req.headers['x-forwarded-for'] ??=
    // …`), which on a dual-stack listener looks like this. The e2e rate-limit
    // gate depends on it producing a real bucket.
    expect(
      clientIpFromHeaders(
        new Headers({ "x-forwarded-for": "::ffff:127.0.0.1" }),
      ),
    ).toBe("::ffff:127.0.0.1");
    expect(clientIpFromHeaders(new Headers({ "x-forwarded-for": "::1" }))).toBe(
      "::1",
    );
  });

  it("strips ports and rejects non-address junk", () => {
    expect(
      clientIpFromHeaders(new Headers({ "x-real-ip": "203.0.113.7:44321" })),
    ).toBe("203.0.113.7");
    expect(
      clientIpFromHeaders(new Headers({ "x-real-ip": "[2001:db8::1]:443" })),
    ).toBe("2001:db8::1");
    expect(
      clientIpFromHeaders(new Headers({ "x-real-ip": "[]:443" })),
    ).toBeNull();
    // Junk (or a padded key-bloat attempt) never reaches the Redis key. The
    // XFF fallback is junk too, so the result is `null`, not a bad bucket.
    expect(
      clientIpFromHeaders(
        new Headers({
          "x-real-ip": "not an ip",
          "x-forwarded-for": `${"a".repeat(200)}`,
        }),
      ),
    ).toBeNull();
  });

  it("returns null when no IP header is present", () => {
    expect(clientIpFromHeaders(new Headers())).toBeNull();
  });

  it("reads the hop count from TRUSTED_PROXY_HOPS, defaulting to one hop", () => {
    const h = new Headers({
      "x-forwarded-for": "9.9.9.9, 203.0.113.7, 10.0.0.9",
    });
    restoreEnv = withEnv({ TRUSTED_PROXY_HOPS: "2" });
    expect(clientIpFromHeaders(h)).toBe("203.0.113.7");
    // Unparseable / unset config falls back to the documented default…
    Object.assign(env, { TRUSTED_PROXY_HOPS: undefined });
    expect(DEFAULT_TRUSTED_PROXY_HOPS).toBe(1);
    expect(clientIpFromHeaders(h)).toBe("10.0.0.9");
    // …and so does a nonsensical negative hop count.
    Object.assign(env, { TRUSTED_PROXY_HOPS: "-1" });
    expect(clientIpFromHeaders(h)).toBe("10.0.0.9");
  });
});

describe("per-IP limits cannot be bypassed by forging X-Forwarded-For", () => {
  it("buckets on the trusted hop even when the client rotates XFF per request", async () => {
    const r = new InMemoryRedis();
    const now = 1_000_000;
    // Same attacker, one real peer, a fresh forged left-most entry each time —
    // exactly the magic-link email-bombing shape from the audit.
    const results = [];
    for (let i = 0; i < 7; i++) {
      const headers = new Headers({
        "x-forwarded-for": `9.9.9.${i}, 203.0.113.7`,
      });
      const ip = clientIpFromHeaders(headers);
      expect(ip).toBe("203.0.113.7");
      results.push(
        await check(
          "sign-in:ip",
          ip as string,
          { limit: 5, windowMs: 5 * 60_000 },
          { redis: r, now: () => now },
        ),
      );
    }
    // 5/5min per IP: the first five pass, everything after is rejected.
    expect(results.filter((res) => res.ok)).toHaveLength(5);
    expect(results.slice(5).every((res) => !res.ok)).toBe(true);
  });
});
