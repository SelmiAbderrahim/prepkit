// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { InMemoryRedis } from "@/lib/redis";

import { GROWTH_RATE_LIMITS, checkGrowthRateLimit } from "./growth-rate-limits";

describe("growth surface rate limits", () => {
  it("declares independent budgets for every public surface", () => {
    expect(Object.keys(GROWTH_RATE_LIMITS)).toEqual([
      "prepkit.newsletter.subscribe",
      "prepkit.newsletter.manage",
      "prepkit.submissions.duplicate",
      "prepkit.submissions.badge",
    ]);
    for (const value of Object.values(GROWTH_RATE_LIMITS)) {
      expect(value.ip.limit).toBeGreaterThan(0);
      expect(value.subject.limit).toBeGreaterThan(0);
      expect(value.ip.windowMs).toBeGreaterThan(0);
      expect(value.subject.windowMs).toBeGreaterThan(0);
    }
  });

  it("enforces the newsletter subject budget and resets after its fixed window", async () => {
    const redis = new InMemoryRedis();
    let now = Date.parse("2026-09-29T00:00:00.000Z");
    const opts = { redis, now: () => now };
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await expect(
        checkGrowthRateLimit(
          "prepkit.newsletter.subscribe",
          { ip: null, subject: "email-hash" },
          opts,
        ),
      ).resolves.toMatchObject({ ok: true });
      now += 1;
    }
    await expect(
      checkGrowthRateLimit(
        "prepkit.newsletter.subscribe",
        { ip: null, subject: "email-hash" },
        opts,
      ),
    ).resolves.toMatchObject({ ok: false, retryAfterMs: 24 * 60 * 60_000 });
    now += 24 * 60 * 60_000 + 1;
    await expect(
      checkGrowthRateLimit(
        "prepkit.newsletter.subscribe",
        { ip: null, subject: "email-hash" },
        opts,
      ),
    ).resolves.toMatchObject({ ok: true });
  });

  it("returns the first IP failure without consuming the subject budget", async () => {
    const redis = new InMemoryRedis();
    const now = vi.fn(() => 1_800_000_000_000);
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await checkGrowthRateLimit(
        "prepkit.newsletter.subscribe",
        { ip: "198.51.100.42", subject: `subject-${attempt}` },
        { redis, now },
      );
      now.mockReturnValue(now() + 1);
    }
    const denied = await checkGrowthRateLimit(
      "prepkit.newsletter.subscribe",
      { ip: "198.51.100.42", subject: "unused-subject" },
      { redis, now },
    );
    expect(denied).toMatchObject({ ok: false, remaining: 0 });
    await expect(
      checkGrowthRateLimit(
        "prepkit.newsletter.subscribe",
        { ip: "198.51.100.43", subject: "unused-subject" },
        { redis, now },
      ),
    ).resolves.toMatchObject({ ok: true });
  });

  it("allows a request with no rate-limit identities", async () => {
    await expect(
      checkGrowthRateLimit("prepkit.newsletter.subscribe", {
        ip: null,
        subject: null,
      }),
    ).resolves.toEqual({
      ok: true,
      remaining: Number.POSITIVE_INFINITY,
      retryAfterMs: 0,
    });
  });
});
