import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  class NewsletterError extends Error {
    code: "NOT_FOUND" | "CONFLICT";
    constructor(code: "NOT_FOUND" | "CONFLICT") {
      super(code);
      this.code = code;
    }
  }
  return {
    NewsletterError,
    verifyBotToken: vi.fn(),
    checkGrowthRateLimit: vi.fn(),
    subscribeToNewsletter: vi.fn(),
    confirmNewsletter: vi.fn(),
    newsletterManageState: vi.fn(),
    updateNewsletterPreferences: vi.fn(),
    unsubscribeNewsletter: vi.fn(),
    hashNewsletterEmail: vi.fn(() => "synthetic-email-hash"),
    hashNewsletterToken: vi.fn(() => "synthetic-token-hash"),
  };
});

vi.mock("@/lib/bot-defense", () => ({ verifyBotToken: mocks.verifyBotToken }));
vi.mock("@/server/prepkit/growth-rate-limits", () => ({
  checkGrowthRateLimit: mocks.checkGrowthRateLimit,
}));
vi.mock("@/server/prepkit/newsletter", () => ({
  NewsletterError: mocks.NewsletterError,
  subscribeToNewsletter: mocks.subscribeToNewsletter,
  confirmNewsletter: mocks.confirmNewsletter,
  newsletterManageState: mocks.newsletterManageState,
  updateNewsletterPreferences: mocks.updateNewsletterPreferences,
  unsubscribeNewsletter: mocks.unsubscribeNewsletter,
  hashNewsletterEmail: mocks.hashNewsletterEmail,
}));
vi.mock("@/server/prepkit/newsletter-tokens", () => ({
  hashNewsletterToken: mocks.hashNewsletterToken,
}));

import { type ErrorKey, translateError } from "@/lib/i18n/errors";
import type { Context } from "../context";
import { growthRouter } from "./growth";

const TOKEN = "synthetic-manage-token-that-is-long-enough";

function context(locale: "en" | "ar" = "en"): Context {
  return {
    db: {} as Context["db"],
    session: null,
    locale,
    ip: "198.51.100.42",
    t: (key: ErrorKey) => translateError(key, locale),
  };
}

function adminContext(locale: "en" | "ar" = "en"): Context {
  return {
    ...context(locale),
    session: {
      user: {
        id: "42000000-0000-4000-8000-000000000042",
        emailVerified: true,
      },
      session: { expiresAt: new Date("2099-01-01T00:00:00.000Z") },
    } as Context["session"],
  };
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) {
    if (typeof mock === "function" && "mockReset" in mock) {
      (mock as ReturnType<typeof vi.fn>).mockReset();
    }
  }
  mocks.hashNewsletterEmail.mockReturnValue("synthetic-email-hash");
  mocks.hashNewsletterToken.mockReturnValue("synthetic-token-hash");
  mocks.verifyBotToken.mockResolvedValue({ ok: true, skipped: true });
  mocks.checkGrowthRateLimit.mockResolvedValue({ ok: true });
  mocks.subscribeToNewsletter.mockResolvedValue({ status: "check_inbox" });
  mocks.confirmNewsletter.mockResolvedValue({
    status: "confirmed",
    manageToken: TOKEN,
  });
  mocks.newsletterManageState.mockResolvedValue({
    status: "confirmed",
    frequency: "weekly",
    maskedEmail: "p***n@example.invalid",
  });
  mocks.updateNewsletterPreferences.mockResolvedValue({
    status: "confirmed",
    frequency: "monthly",
    maskedEmail: "p***n@example.invalid",
  });
  mocks.unsubscribeNewsletter.mockResolvedValue({ status: "unsubscribed" });
});

describe("growth public router", () => {
  it("validates, bot-checks, rate-limits, normalizes, and subscribes without enumeration", async () => {
    const caller = growthRouter.createCaller(context("ar"));
    await expect(
      caller.subscribe({
        email: " Person@Example.Invalid ",
        locale: "ar",
        surface: "newsletter_page",
        consent: true,
        botToken: "synthetic-bot-token",
      }),
    ).resolves.toEqual({ status: "check_inbox" });
    expect(mocks.checkGrowthRateLimit).toHaveBeenCalledWith(
      "prepkit.newsletter.subscribe",
      { ip: "198.51.100.42", subject: "synthetic-email-hash" },
    );
    expect(mocks.verifyBotToken).toHaveBeenCalledWith("synthetic-bot-token", {
      remoteip: "198.51.100.42",
    });
    expect(mocks.subscribeToNewsletter).toHaveBeenCalledWith(
      {},
      {
        email: "person@example.invalid",
        locale: "ar",
        source: "newsletter_page",
        userId: null,
      },
    );
  });

  it("associates an authenticated subscriber without requiring authentication", async () => {
    const caller = growthRouter.createCaller(adminContext());
    await caller.subscribe({
      email: "member@example.invalid",
      locale: "en",
      surface: "home",
      consent: true,
    });
    expect(mocks.subscribeToNewsletter).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        email: "member@example.invalid",
        userId: "42000000-0000-4000-8000-000000000042",
      }),
    );
  });

  it.each([
    [
      { email: "bad", locale: "en", surface: "home", consent: true },
      "BAD_REQUEST",
    ],
    [
      {
        email: "person@example.invalid",
        locale: "en",
        surface: "home",
        consent: false,
      },
      "BAD_REQUEST",
    ],
    [
      {
        email: "person@example.invalid",
        locale: "en",
        surface: "home",
        consent: true,
        extra: true,
      },
      "BAD_REQUEST",
    ],
  ])("rejects invalid subscribe input %#", async (input, code) => {
    await expect(
      growthRouter.createCaller(context()).subscribe(input),
    ).rejects.toMatchObject({ code });
    expect(mocks.subscribeToNewsletter).not.toHaveBeenCalled();
  });

  it("maps bot refusal and independent rate-limit refusal", async () => {
    mocks.verifyBotToken.mockResolvedValue({ ok: false });
    const input = {
      email: "person@example.invalid",
      locale: "en" as const,
      surface: "home" as const,
      consent: true as const,
    };
    await expect(
      growthRouter.createCaller(context()).subscribe(input),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    mocks.verifyBotToken.mockResolvedValue({ ok: true });
    mocks.checkGrowthRateLimit.mockResolvedValue({ ok: false });
    await expect(
      growthRouter.createCaller(context()).subscribe(input),
    ).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
  });

  it("routes confirmation, manage, preference, and unsubscribe through a hashed token budget", async () => {
    const caller = growthRouter.createCaller(context());
    await expect(caller.confirm({ token: TOKEN })).resolves.toMatchObject({
      status: "confirmed",
    });
    await expect(caller.manage({ token: TOKEN })).resolves.toMatchObject({
      frequency: "weekly",
    });
    await expect(
      caller.updatePreferences({ token: TOKEN, frequency: "monthly" }),
    ).resolves.toMatchObject({ frequency: "monthly" });
    await expect(caller.unsubscribe({ token: TOKEN })).resolves.toMatchObject({
      status: "unsubscribed",
    });
    expect(mocks.checkGrowthRateLimit).toHaveBeenCalledTimes(4);
    expect(mocks.hashNewsletterToken).toHaveBeenCalledTimes(4);
  });

  it.each(["confirm", "manage", "updatePreferences", "unsubscribe"] as const)(
    "rejects malformed %s input before storage",
    async (procedure) => {
      const caller = growthRouter.createCaller(context());
      const input =
        procedure === "updatePreferences"
          ? { token: "short", frequency: "daily" }
          : { token: "short" };
      await expect(
        (caller[procedure] as (value: unknown) => Promise<unknown>)(input),
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    },
  );

  it.each([
    [new mocks.NewsletterError("NOT_FOUND"), "NOT_FOUND"],
    [new mocks.NewsletterError("CONFLICT"), "CONFLICT"],
    [new TypeError("synthetic"), "INTERNAL_SERVER_ERROR"],
  ])("maps service failure %# without private data", async (error, code) => {
    mocks.confirmNewsletter.mockRejectedValue(error);
    await expect(
      growthRouter.createCaller(context("ar")).confirm({ token: TOKEN }),
    ).rejects.toMatchObject({ code });
  });
});
