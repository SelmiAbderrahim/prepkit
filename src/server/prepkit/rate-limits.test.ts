import { describe, expect, it } from "vitest";

import { InMemoryRedis } from "@/lib/redis";
import { PREPKIT_RATE_LIMITS, checkPrepkitRateLimit } from "./rate-limits";

describe("PrepKit rate limits", () => {
  it("locks the sign-in, account and member budgets", () => {
    expect(PREPKIT_RATE_LIMITS).toEqual({
      "prepkit.support.write": {
        ip: { limit: 120, windowMs: 60_000 },
        subject: { limit: 120, windowMs: 3_600_000 },
      },
      "prepkit.support.webhook": {
        ip: { limit: 300, windowMs: 60_000 },
        subject: { limit: 60, windowMs: 3_600_000 },
      },
      "prepkit.auth.signIn": {
        ip: { limit: 5, windowMs: 300_000 },
        subject: { limit: 3, windowMs: 900_000 },
      },
      "prepkit.members.upvote": {
        ip: { limit: 120, windowMs: 60_000 },
        subject: { limit: 60, windowMs: 60_000 },
      },
      "prepkit.members.report": {
        ip: { limit: 20, windowMs: 3_600_000 },
        subject: { limit: 10, windowMs: 3_600_000 },
      },
      "prepkit.account.read": {
        ip: { limit: 120, windowMs: 60_000 },
        subject: { limit: 60, windowMs: 60_000 },
      },
      "prepkit.account.write": {
        ip: { limit: 60, windowMs: 600_000 },
        subject: { limit: 30, windowMs: 600_000 },
      },
      "prepkit.account.export": {
        ip: { limit: 10, windowMs: 3_600_000 },
        subject: { limit: 5, windowMs: 3_600_000 },
      },
      "prepkit.account.delete": {
        ip: { limit: 10, windowMs: 3_600_000 },
        subject: { limit: 5, windowMs: 3_600_000 },
      },
      // Prompt 67: targeted prep.
      "prepkit.jobs.read": {
        ip: { limit: 120, windowMs: 60_000 },
        subject: { limit: 60, windowMs: 60_000 },
      },
      "prepkit.jobs.write": {
        ip: { limit: 60, windowMs: 600_000 },
        subject: { limit: 30, windowMs: 600_000 },
      },
      "prepkit.drills.read": {
        ip: { limit: 120, windowMs: 60_000 },
        subject: { limit: 60, windowMs: 60_000 },
      },
      "prepkit.drills.write": {
        ip: { limit: 60, windowMs: 600_000 },
        subject: { limit: 30, windowMs: 600_000 },
      },
      "prepkit.rounds.read": {
        ip: { limit: 120, windowMs: 60_000 },
        subject: { limit: 60, windowMs: 60_000 },
      },
      "prepkit.rounds.write": {
        ip: { limit: 60, windowMs: 600_000 },
        subject: { limit: 30, windowMs: 600_000 },
      },
      "prepkit.flashcards.read": {
        ip: { limit: 120, windowMs: 60_000 },
        subject: { limit: 60, windowMs: 60_000 },
      },
      "prepkit.flashcards.write": {
        ip: { limit: 240, windowMs: 60_000 },
        subject: { limit: 120, windowMs: 60_000 },
      },
      "prepkit.submissions.create": {
        ip: { limit: 10, windowMs: 3_600_000 },
        subject: { limit: 5, windowMs: 86_400_000 },
      },
    });
  });

  it("allows a request with no trusted IP or subject", async () => {
    await expect(
      checkPrepkitRateLimit(
        "prepkit.auth.signIn",
        { ip: null, subject: null },
        { redis: new InMemoryRedis(), now: () => 1_000 },
      ),
    ).resolves.toEqual({
      ok: true,
      remaining: Number.POSITIVE_INFINITY,
      retryAfterMs: 0,
    });
  });

  it("enforces independent IP and normalized-subject sign-in budgets", async () => {
    const redis = new InMemoryRedis();
    const opts = { redis, now: () => 1_000 };
    for (let n = 0; n < 3; n += 1) {
      expect(
        (
          await checkPrepkitRateLimit(
            "prepkit.auth.signIn",
            { ip: `203.0.113.${n}`, subject: "email-hash" },
            opts,
          )
        ).ok,
      ).toBe(true);
    }
    expect(
      (
        await checkPrepkitRateLimit(
          "prepkit.auth.signIn",
          { ip: "203.0.113.99", subject: "email-hash" },
          opts,
        )
      ).ok,
    ).toBe(false);

    const second = new InMemoryRedis();
    for (let n = 0; n < 5; n += 1) {
      expect(
        (
          await checkPrepkitRateLimit(
            "prepkit.auth.signIn",
            { ip: "203.0.113.7", subject: `hash-${n}` },
            { redis: second, now: () => 1_000 },
          )
        ).ok,
      ).toBe(true);
    }
    expect(
      (
        await checkPrepkitRateLimit(
          "prepkit.auth.signIn",
          { ip: "203.0.113.7", subject: "fresh-hash" },
          { redis: second, now: () => 1_000 },
        )
      ).ok,
    ).toBe(false);
  });

  it.each([
    ["prepkit.support.write", 120],
    ["prepkit.submissions.create", 5],
  ] as const)("enforces the %s subject budget", async (scope, limit) => {
    const redis = new InMemoryRedis();
    const options = { redis, now: () => 1_797_000_000_000 };
    for (let count = 0; count < limit; count += 1) {
      await expect(
        checkPrepkitRateLimit(
          scope,
          { ip: `8.8.8.${count % 255}`, subject: "fixed-subject" },
          options,
        ),
      ).resolves.toMatchObject({ ok: true });
    }
    await expect(
      checkPrepkitRateLimit(
        scope,
        { ip: "8.8.4.4", subject: "fixed-subject" },
        options,
      ),
    ).resolves.toMatchObject({ ok: false });
  });

  it("enforces the submission-create IP budget across distinct subjects", async () => {
    const redis = new InMemoryRedis();
    const options = { redis, now: () => 1_797_000_000_000 };
    for (let count = 0; count < 10; count += 1) {
      await expect(
        checkPrepkitRateLimit(
          "prepkit.submissions.create",
          { ip: "8.8.8.8", subject: `subject-${count}` },
          options,
        ),
      ).resolves.toMatchObject({ ok: true });
    }
    await expect(
      checkPrepkitRateLimit(
        "prepkit.submissions.create",
        { ip: "8.8.8.8", subject: "new-subject" },
        options,
      ),
    ).resolves.toMatchObject({ ok: false });
  });
});
