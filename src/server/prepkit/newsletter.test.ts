// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  NewsletterError,
  confirmNewsletter,
  newsletterLinks,
  purgeExpiredNewsletterRequests,
  subscribeToNewsletter,
  unsubscribeNewsletter,
  updateNewsletterPreferences,
} from "./newsletter";
import { signNewsletterToken } from "./newsletter-tokens";

const ID = "42000000-0000-4000-8000-000000000042";
const CLOCK = new Date("2026-09-29T12:00:00.000Z");
const previous = {
  appUrl: process.env.NEXT_PUBLIC_APP_URL,
  newsletterSecret: process.env.PREPKIT_NEWSLETTER_SECRET,
};

beforeEach(() => {
  process.env.PREPKIT_NEWSLETTER_SECRET =
    "prompt-42-synthetic-newsletter-secret";
});

afterEach(() => {
  vi.useRealTimers();
  if (previous.appUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
  else process.env.NEXT_PUBLIC_APP_URL = previous.appUrl;
  if (previous.newsletterSecret === undefined)
    delete process.env.PREPKIT_NEWSLETTER_SECRET;
  else process.env.PREPKIT_NEWSLETTER_SECRET = previous.newsletterSecret;
});

describe("newsletter defensive contracts", () => {
  it("builds fragment-safe links from the fallback origin and trims configured slashes", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    const fallback = newsletterLinks({
      subscriberId: ID,
      tokenVersion: 2,
      locale: "ar",
      now: CLOCK,
    });
    expect(fallback.confirmUrl).toMatch(
      /^http:\/\/localhost:3000\/ar\/newsletter\/confirm#token=/,
    );
    expect(fallback.oneClickUnsubscribeUrl).toContain(
      "http://localhost:3000/api/prepkit/newsletter/unsubscribe?token=",
    );
    expect(fallback.confirmUrl).not.toContain("?token=");

    process.env.NEXT_PUBLIC_APP_URL = "https://prepkit.example///";
    const configured = newsletterLinks({
      subscriberId: ID,
      tokenVersion: 3,
      locale: "en",
      now: CLOCK,
    });
    expect(configured.manageUrl).toMatch(
      /^https:\/\/prepkit\.example\/en\/newsletter\/preferences#token=/,
    );
  });

  it("fails closed when an insert unexpectedly returns no subscriber", async () => {
    const tx = {
      execute: vi.fn().mockResolvedValue(undefined),
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            for: vi.fn().mockResolvedValue([]),
          })),
        })),
      })),
      insert: vi.fn(() => ({
        values: vi.fn(() => ({ returning: vi.fn().mockResolvedValue([]) })),
      })),
    };
    const database = { transaction: vi.fn((work) => work(tx)) };
    await expect(
      subscribeToNewsletter(database as never, {
        email: "no-row@example.invalid",
        locale: "en",
        source: "home",
        now: CLOCK,
      }),
    ).rejects.toEqual(new NewsletterError("BAD_REQUEST"));
  });

  it("uses the fixed system clock for every optional time parameter", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(CLOCK);
    await expect(
      confirmNewsletter({} as never, "invalid-token"),
    ).rejects.toEqual(new NewsletterError("NOT_FOUND"));

    const manageToken = signNewsletterToken({ p: "manage", s: ID });
    const row = {
      id: ID,
      status: "confirmed",
      frequency: "weekly",
      locale: "en",
      email: "clock@example.invalid",
    };
    const manageTx = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({ limit: vi.fn().mockResolvedValue([row]) })),
        })),
      })),
    };
    const manageDb = { transaction: vi.fn((work) => work(manageTx)) };
    await expect(
      updateNewsletterPreferences(manageDb as never, {
        token: manageToken,
        frequency: "weekly",
      }),
    ).resolves.toMatchObject({ frequency: "weekly" });
    row.email = null as never;
    await expect(
      updateNewsletterPreferences(manageDb as never, {
        token: manageToken,
        frequency: "weekly",
      }),
    ).resolves.toMatchObject({ maskedEmail: null });

    const unsubscribeDb = {
      transaction: vi.fn((work) => work({})),
    };
    await expect(
      unsubscribeNewsletter(unsubscribeDb as never, "invalid-token"),
    ).rejects.toEqual(new NewsletterError("NOT_FOUND"));

    const purgeReturning = vi.fn().mockResolvedValue([]);
    const purgeDb = {
      delete: vi.fn(() => ({
        where: vi.fn(() => ({ returning: purgeReturning })),
      })),
    };
    await expect(
      purgeExpiredNewsletterRequests(purgeDb as never),
    ).resolves.toBe(0);
  });
});
