import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  checkPrepkitRateLimit: vi.fn(),
  listSavedItems: vi.fn(),
  progressSummaries: vi.fn(),
  readAccountProfile: vi.fn(),
  recentInterviews: vi.fn(),
  savedTotals: vi.fn(),
  updateAccountPreferences: vi.fn(),
  updateAccountLocale: vi.fn(),
  updateAccountProfile: vi.fn(),
  exportAccountData: vi.fn(),
  deleteAccount: vi.fn(),
  interviewHistory: vi.fn(),
  interviewTrends: vi.fn(),
  skillProfile: vi.fn(),
}));

vi.mock("@/server/prepkit/rate-limits", () => ({
  checkPrepkitRateLimit: mocks.checkPrepkitRateLimit,
}));
vi.mock("@/server/prepkit/account", async (original) => ({
  ...(await original<typeof import("@/server/prepkit/account")>()),
  ...mocks,
}));

import { type ErrorKey, translateError } from "@/lib/i18n/errors";
import { AccountError } from "@/server/prepkit/account";
import type { Context } from "../context";
import { accountRouter } from "./account";

const USER_ID = "38000000-0000-4000-8000-000000000001";

function context(locale: "en" | "ar" = "en"): Context {
  return {
    db: {} as Context["db"],
    session: {
      user: { id: USER_ID, email: "member@example.test" },
      session: { expiresAt: new Date("2099-01-01T00:00:00.000Z") },
    } as Context["session"],
    locale,
    ip: "192.0.2.38",
    t: (key: ErrorKey) => translateError(key, locale),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  mocks.checkPrepkitRateLimit.mockResolvedValue({ ok: true });
  mocks.listSavedItems.mockResolvedValue({ items: [], hasMore: false });
  mocks.savedTotals.mockResolvedValue({
    listing: 0,
    company: 0,
    question: 0,
    roadmap: 0,
  });
  mocks.progressSummaries.mockResolvedValue([]);
  mocks.recentInterviews.mockResolvedValue([]);
  mocks.readAccountProfile.mockResolvedValue({ name: "Member" });
  mocks.updateAccountProfile.mockResolvedValue({ name: "New" });
  mocks.updateAccountPreferences.mockResolvedValue({ locale: "ar" });
  mocks.updateAccountLocale.mockResolvedValue({ locale: "fr" });
  mocks.exportAccountData.mockResolvedValue({
    format: "prepkit-account-export",
  });
  mocks.deleteAccount.mockResolvedValue({ deleted: true });
  mocks.interviewHistory.mockResolvedValue({ items: [], nextCursor: null });
  mocks.interviewTrends.mockResolvedValue([]);
});

describe("account tRPC ownership boundary", () => {
  it("builds overview and paged saved reads only for the session member", async () => {
    const caller = accountRouter.createCaller(context());
    await expect(caller.overview()).resolves.toMatchObject({
      saved: [],
      progress: [],
      interviews: [],
    });
    await expect(
      caller.saved({ targetType: "roadmap", page: 2 }),
    ).resolves.toMatchObject({
      page: 2,
      hasMore: false,
    });
    expect(mocks.listSavedItems).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      USER_ID,
      { targetType: "roadmap", limit: 24, offset: 24 },
    );
    await expect(caller.saved(undefined)).resolves.toMatchObject({ page: 1 });
    await caller.progress();
    await caller.profile();
    expect(mocks.progressSummaries).toHaveBeenCalledWith(
      expect.anything(),
      USER_ID,
    );
    expect(mocks.readAccountProfile).toHaveBeenCalledWith(
      expect.anything(),
      USER_ID,
    );
  });

  it("validates every write and supplies identity from the session", async () => {
    const caller = accountRouter.createCaller(context("ar"));
    await caller.updateProfile({
      name: " New ",
      requestId: "request-38-profile",
    });
    await caller.updatePreferences({
      locale: "ar",
      newsletterOptIn: true,
      submissionEmails: false,
      requestId: "request-38-preferences",
    });
    await caller.exportData({ requestId: "request-38-export" });
    await caller.deleteAccount({
      confirmEmail: "member@example.test",
      requestId: "request-38-delete",
    });
    expect(mocks.updateAccountProfile).toHaveBeenCalledWith(
      expect.anything(),
      USER_ID,
      { name: "New", requestId: "request-38-profile" },
    );
    expect(mocks.deleteAccount).toHaveBeenCalledWith(
      expect.anything(),
      USER_ID,
      "member@example.test",
      expect.anything(),
    );
    expect(
      mocks.checkPrepkitRateLimit.mock.calls.map(([scope]) => scope),
    ).toEqual([
      "prepkit.account.write",
      "prepkit.account.write",
      "prepkit.account.export",
      "prepkit.account.delete",
    ]);
  });

  it("changes only the session member's locale and validates it (P1-1)", async () => {
    const caller = accountRouter.createCaller(context());
    await caller.updateLocale({ locale: "fr", requestId: "request-62-locale" });
    await caller.updateLocale({ locale: null, requestId: "request-62-clear" });
    expect(mocks.updateAccountLocale).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      USER_ID,
      { locale: "fr", requestId: "request-62-locale" },
    );
    expect(mocks.updateAccountLocale).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      USER_ID,
      { locale: null, requestId: "request-62-clear" },
    );
    expect(mocks.updateAccountPreferences).not.toHaveBeenCalled();
    await expect(
      caller.updateLocale({ locale: "xx", requestId: "request-62-bad" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller.updateLocale({
        locale: "fr",
        newsletterOptIn: true,
        requestId: "request-62-extra",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("localizes validation, rate-limit, domain, and masked internal failures", async () => {
    const caller = accountRouter.createCaller(context("ar"));
    await expect(caller.saved({ page: 0 })).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: translateError("accountValidation", "ar"),
    });
    await expect(
      caller.updateProfile({ name: "x", requestId: "short" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    mocks.checkPrepkitRateLimit.mockResolvedValueOnce({ ok: false });
    await expect(caller.profile()).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
      message: translateError("tooManyRequests", "ar"),
    });
    mocks.readAccountProfile.mockRejectedValueOnce(
      new AccountError("NOT_FOUND", "notFound"),
    );
    await expect(caller.profile()).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: translateError("notFound", "ar"),
    });
    mocks.readAccountProfile.mockRejectedValueOnce(new Error("private"));
    await expect(caller.profile()).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: translateError("internal", "ar"),
    });
  });
});

describe("practice history and trends (prompt 61 P2.11)", () => {
  it("pages history for the session member with a bounded limit", async () => {
    const caller = accountRouter.createCaller(context());
    await caller.interviewHistory(undefined);
    await caller.interviewHistory({ cursor: "opaque-cursor", limit: 50 });
    expect(mocks.interviewHistory).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      USER_ID,
      { limit: 20 },
    );
    expect(mocks.interviewHistory).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      USER_ID,
      { cursor: "opaque-cursor", limit: 50 },
    );
    for (const input of [
      { limit: 51 },
      { limit: 0 },
      { cursor: "" },
      { cursor: "c".repeat(201) },
      { userId: USER_ID },
    ])
      await expect(
        caller.interviewHistory(input as never),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.interviewHistory).toHaveBeenCalledTimes(2);
  });

  it("maps a forged cursor to a validation error without detail", async () => {
    mocks.interviewHistory.mockRejectedValue(
      new AccountError("BAD_REQUEST", "accountValidation"),
    );
    await expect(
      accountRouter
        .createCaller(context("ar"))
        .interviewHistory({ cursor: "forged" }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: translateError("accountValidation", "ar"),
    });
  });

  it("returns trends, with the skill profile with the weakness loop on (prompt 67 W.1)", async () => {
    vi.stubEnv("PREPKIT_FEATURE_WEAKNESS_LOOP", "true");
    const profile = { sessions: 0 };
    mocks.skillProfile.mockResolvedValue(profile);
    mocks.interviewTrends.mockResolvedValue([
      { mode: "technical", rubricVersion: 1, points: [] },
    ]);
    const caller = accountRouter.createCaller(context());
    await expect(caller.interviewTrends()).resolves.toEqual({
      groups: [{ mode: "technical", rubricVersion: 1, points: [] }],
      profile,
    });
    expect(mocks.skillProfile).toHaveBeenCalledWith(expect.anything(), USER_ID);
    vi.stubEnv("PREPKIT_FEATURE_WEAKNESS_LOOP", "false");
    await expect(caller.interviewTrends()).resolves.not.toHaveProperty(
      "profile",
    );
    vi.unstubAllEnvs();
  });

  it("rate limits history reads", async () => {
    mocks.checkPrepkitRateLimit.mockResolvedValue({ ok: false });
    await expect(
      accountRouter.createCaller(context()).interviewHistory({}),
    ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    await expect(
      accountRouter.createCaller(context()).interviewTrends(),
    ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(mocks.interviewHistory).not.toHaveBeenCalled();
  });
});
