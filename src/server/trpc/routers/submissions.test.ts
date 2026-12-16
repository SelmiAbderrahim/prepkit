import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  verifyBotToken: vi.fn(),
  checkPrepkitRateLimit: vi.fn(),
  checkGrowthRateLimit: vi.fn(),
  createSubmission: vi.fn(),
  verifyGuestSubmission: vi.fn(),
  submissionByStatusToken: vi.fn(),
  resubmitSubmission: vi.fn(),
  moderationQueue: vi.fn(),
  decideSubmission: vi.fn(),
  checkSubmissionBadge: vi.fn(),
  checkBadgeForStatusToken: vi.fn(),
  submissionDuplicateHint: vi.fn(),
  createItemReport: vi.fn(),
}));

vi.mock("@/lib/bot-defense", () => ({ verifyBotToken: mocks.verifyBotToken }));
vi.mock("@/server/prepkit/rate-limits", () => ({
  checkPrepkitRateLimit: mocks.checkPrepkitRateLimit,
}));
vi.mock("@/server/prepkit/growth-rate-limits", () => ({
  checkGrowthRateLimit: mocks.checkGrowthRateLimit,
}));
vi.mock("@/server/prepkit/submission-badges", () => ({
  checkSubmissionBadge: mocks.checkSubmissionBadge,
  checkBadgeForStatusToken: mocks.checkBadgeForStatusToken,
}));
vi.mock("@/server/prepkit/member-actions", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/prepkit/member-actions")>();
  return { ...actual, createItemReport: mocks.createItemReport };
});
vi.mock("@/server/prepkit/submissions", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/prepkit/submissions")>();
  return {
    ...actual,
    createSubmission: mocks.createSubmission,
    verifyGuestSubmission: mocks.verifyGuestSubmission,
    submissionByStatusToken: mocks.submissionByStatusToken,
    resubmitSubmission: mocks.resubmitSubmission,
    moderationQueue: mocks.moderationQueue,
    decideSubmission: mocks.decideSubmission,
    submissionDuplicateHint: mocks.submissionDuplicateHint,
  };
});

import { type ErrorKey, translateError } from "@/lib/i18n/errors";
import { SubmissionError } from "@/server/prepkit/submissions";
import type { Context } from "../context";
import { submissionsRouter } from "./submissions";

const USER_ID = "24000000-0000-4000-8000-000000000010";
const SUBMISSION_ID = "24000000-0000-4000-8000-000000000011";
const TOKEN = "s".repeat(43);

const proposal = {
  title: "Synthetic guide",
  description: "Deterministic original fixture.",
  url: "https://example.invalid/guide",
  publisherName: "Fixture Publisher",
  type: "resource" as const,
  difficulty: "medium",
  priceModel: "free" as const,
  priceMinor: null,
  currency: null,
  disclosure: null,
  categories: ["algorithms"],
  tags: ["arrays"],
  roles: ["software-engineer"],
  languages: ["typescript"],
  originalContentConfirmed: true as const,
};

function context(
  locale: "en" | "ar" = "en",
  session: Context["session"] = null,
): Context {
  return {
    db: {} as Context["db"],
    session,
    locale,
    ip: "198.51.100.24",
    t: (key: ErrorKey) => translateError(key, locale),
  };
}

function signedIn(verified = true): Context["session"] {
  return {
    user: { id: USER_ID, emailVerified: verified },
    session: { expiresAt: new Date("2099-01-01T00:00:00.000Z") },
  } as Context["session"];
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.verifyBotToken.mockResolvedValue({ ok: true, skipped: true });
  mocks.checkPrepkitRateLimit.mockResolvedValue({
    ok: true,
    remaining: 4,
    retryAfterMs: 0,
  });
  mocks.checkGrowthRateLimit.mockResolvedValue({ ok: true });
  mocks.createSubmission.mockResolvedValue({
    kind: "created",
    id: SUBMISSION_ID,
    status: "draft",
    statusToken: TOKEN,
    verificationSent: true,
  });
  mocks.verifyGuestSubmission.mockResolvedValue({
    id: SUBMISSION_ID,
    status: "pending",
  });
  mocks.submissionByStatusToken.mockResolvedValue({
    id: SUBMISSION_ID,
    status: "pending",
  });
  mocks.resubmitSubmission.mockResolvedValue({
    kind: "updated",
    id: SUBMISSION_ID,
    status: "pending",
  });
  mocks.moderationQueue.mockResolvedValue({ items: [], nextCursor: null });
  mocks.checkSubmissionBadge.mockResolvedValue({
    passed: true,
    status: "passed",
  });
  mocks.checkBadgeForStatusToken.mockResolvedValue({
    status: "passed",
    verifiedAt: new Date("2026-09-29T12:00:00.000Z"),
  });
  mocks.submissionDuplicateHint.mockResolvedValue({ kind: "none" });
  mocks.decideSubmission.mockResolvedValue({
    id: SUBMISSION_ID,
    status: "approved",
    listingId: "24000000-0000-4000-8000-000000000012",
    replayed: false,
  });
  mocks.createItemReport.mockResolvedValue({
    id: "24000000-0000-4000-8000-000000000099",
    status: "open",
  });
});

describe("submission item-report handoff", () => {
  const report = {
    targetType: "company" as const,
    targetId: SUBMISSION_ID,
    reason: "outdated_policy" as const,
    details: "The dated source should be checked again.",
    locale: "ar" as const,
    requestId: "report-request-34",
  };

  it("requires a member, scopes the prefilled report, and rate limits sending", async () => {
    await expect(
      submissionsRouter.createCaller(context("en")).report(report),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    const caller = submissionsRouter.createCaller(context("ar", signedIn()));
    await expect(caller.report(report)).resolves.toMatchObject({
      status: "open",
    });
    expect(mocks.createItemReport).toHaveBeenCalledWith(
      expect.anything(),
      USER_ID,
      report,
    );
    expect(mocks.checkPrepkitRateLimit).toHaveBeenCalledWith(
      "prepkit.members.report",
      { ip: "198.51.100.24", subject: USER_ID },
    );
    mocks.checkPrepkitRateLimit.mockResolvedValue({
      ok: false,
      remaining: 0,
      retryAfterMs: 60_000,
    });
    await expect(caller.report(report)).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
      message: translateError("memberActionRateLimit", "ar"),
    });
  });

  it("rejects strict malformed input and localizes service failures", async () => {
    const caller = submissionsRouter.createCaller(context("ar", signedIn()));
    await expect(
      caller.report({ ...report, unexpected: true } as never),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: translateError("memberActionValidation", "ar"),
    });
    const { MemberActionError } = await import(
      "@/server/prepkit/member-actions"
    );
    mocks.createItemReport.mockRejectedValueOnce(
      new MemberActionError("NOT_FOUND"),
    );
    await expect(caller.report(report)).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: translateError("memberActionNotFound", "ar"),
    });
    mocks.createItemReport.mockRejectedValueOnce(
      new MemberActionError("CONFLICT"),
    );
    await expect(caller.report(report)).rejects.toMatchObject({
      code: "CONFLICT",
      message: translateError("memberActionConflict", "ar"),
    });
    mocks.createItemReport.mockRejectedValueOnce(new Error("private"));
    await expect(caller.report(report)).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: translateError("internal", "ar"),
    });
  });
});

describe("submission public router", () => {
  it.each(["en", "ar"] as const)(
    "submits a guest with explicit %s locale and guarded identity",
    async (locale) => {
      const result = await submissionsRouter
        .createCaller(context(locale))
        .create({
          proposal,
          listingKind: "free_with_badge",
          email: "Guest@Example.invalid",
          locale,
          botToken: "fixture-token",
        });
      expect(result).toMatchObject({
        status: "draft",
        verificationSent: true,
        message: translateError("submissionStateDraft", locale),
      });
      expect(mocks.checkPrepkitRateLimit).toHaveBeenCalledWith(
        "prepkit.submissions.create",
        expect.objectContaining({ ip: "198.51.100.24" }),
      );
      expect(mocks.verifyBotToken).toHaveBeenCalledWith("fixture-token", {
        remoteip: "198.51.100.24",
      });
      expect(mocks.createSubmission).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          email: "Guest@Example.invalid",
          member: null,
          locale,
        }),
      );
    },
  );

  it("uses the verified session identity and returns typed duplicates", async () => {
    mocks.createSubmission.mockResolvedValue({
      kind: "duplicate",
      target: {
        targetType: "submission",
        id: SUBMISSION_ID,
        status: "pending",
      },
    });
    const result = await submissionsRouter
      .createCaller(context("en", signedIn()))
      .create({ proposal, listingKind: "free_with_badge", locale: "en" });
    expect(result).toMatchObject({
      kind: "duplicate",
      message: translateError("submissionDuplicate", "en"),
    });
    expect(mocks.createSubmission).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        member: { id: USER_ID, emailVerified: true },
        email: undefined,
      }),
    );
  });

  it("guards create/resubmit with independent rate and bot outcomes", async () => {
    mocks.checkPrepkitRateLimit.mockResolvedValueOnce({
      ok: false,
      remaining: 0,
      retryAfterMs: 1000,
    });
    await expect(
      submissionsRouter.createCaller(context("ar")).create({
        proposal,
        listingKind: "free_with_badge",
        email: "guest@example.invalid",
        locale: "ar",
      }),
    ).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
      message: translateError("submissionRateLimit", "ar"),
    });
    mocks.checkPrepkitRateLimit.mockResolvedValue({
      ok: true,
      remaining: 1,
      retryAfterMs: 0,
    });
    mocks.verifyBotToken.mockResolvedValue({
      ok: false,
      reason: "missing_token",
    });
    await expect(
      submissionsRouter.createCaller(context()).resubmit({
        statusToken: TOKEN,
        proposal,
      }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: translateError("submissionBotDefense", "en"),
    });
    expect(mocks.createSubmission).not.toHaveBeenCalled();
    expect(mocks.resubmitSubmission).not.toHaveBeenCalled();
  });

  it("validates guest email, commercial disclosure, tokens, and strict shapes", async () => {
    for (const action of [
      () =>
        submissionsRouter.createCaller(context()).create({
          proposal,
          listingKind: "free_with_badge",
          email: "bad",
          locale: "en",
        }),
      () =>
        submissionsRouter.createCaller(context()).create({
          proposal,
          listingKind: "paid",
          email: "guest@example.invalid",
          locale: "en",
        }),
      () =>
        submissionsRouter
          .createCaller(context())
          .verifyGuest({ token: "short" }),
      () =>
        submissionsRouter.createCaller(context()).status({ token: "short" }),
    ]) {
      await expect(action()).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: translateError("submissionValidation", "en"),
      });
    }
  });

  it("delegates verification, private status, and resubmission", async () => {
    const caller = submissionsRouter.createCaller(context("ar"));
    await expect(caller.verifyGuest({ token: TOKEN })).resolves.toMatchObject({
      status: "pending",
      message: translateError("submissionStatePending", "ar"),
    });
    await expect(caller.status({ token: TOKEN })).resolves.toMatchObject({
      id: SUBMISSION_ID,
    });
    await expect(
      caller.resubmit({ statusToken: TOKEN, proposal, botToken: "ok" }),
    ).resolves.toMatchObject({ kind: "updated" });
    expect(mocks.verifyGuestSubmission).toHaveBeenCalledWith(
      expect.anything(),
      TOKEN,
    );
    expect(mocks.submissionByStatusToken).toHaveBeenCalledWith(
      expect.anything(),
      TOKEN,
    );
    expect(mocks.resubmitSubmission).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ statusToken: TOKEN }),
    );
  });

  it("localizes a duplicate resubmission", async () => {
    mocks.resubmitSubmission.mockResolvedValue({
      kind: "duplicate",
      target: {
        targetType: "submission",
        id: SUBMISSION_ID,
        status: "pending",
      },
    });
    await expect(
      submissionsRouter.createCaller(context("ar")).resubmit({
        statusToken: TOKEN,
        proposal,
        botToken: "ok",
      }),
    ).resolves.toMatchObject({
      kind: "duplicate",
      message: translateError("submissionDuplicate", "ar"),
    });
  });

  it.each([
    ["approved", "submissionStateApproved"],
    ["rejected", "submissionStateRejected"],
    ["needs_changes", "submissionStateNeedsChanges"],
  ] as const)("localizes the %s private status", async (status, key) => {
    mocks.submissionByStatusToken.mockResolvedValue({
      id: SUBMISSION_ID,
      status,
    });
    await expect(
      submissionsRouter.createCaller(context("ar")).status({ token: TOKEN }),
    ).resolves.toMatchObject({ message: translateError(key, "ar") });
  });

  it.each([
    [
      new SubmissionError("BAD_REQUEST", "badge_required"),
      "BAD_REQUEST",
      "submissionBadgeRequired",
    ],
    [
      new SubmissionError("BAD_REQUEST", "badge_missing"),
      "BAD_REQUEST",
      "submissionBadgeMissing",
    ],
    [
      new SubmissionError("CONFLICT", "duplicate"),
      "CONFLICT",
      "submissionDuplicate",
    ],
    [new SubmissionError("NOT_FOUND"), "NOT_FOUND", "submissionNotFound"],
    [new SubmissionError("FORBIDDEN"), "FORBIDDEN", "submissionForbidden"],
    [new SubmissionError("CONFLICT"), "CONFLICT", "submissionConflict"],
    [new SubmissionError("BAD_REQUEST"), "BAD_REQUEST", "submissionValidation"],
  ] as const)("localizes service error %#", async (error, code, key) => {
    mocks.submissionByStatusToken.mockRejectedValue(error);
    await expect(
      submissionsRouter.createCaller(context("ar")).status({ token: TOKEN }),
    ).rejects.toMatchObject({ code, message: translateError(key, "ar") });
  });

  it("covers an anonymous identity and absent trusted IP", async () => {
    const callerContext = context("en");
    callerContext.ip = null;
    await expect(
      submissionsRouter.createCaller(callerContext).create({
        proposal,
        listingKind: "free_with_badge",
        locale: "en",
      }),
    ).resolves.toMatchObject({ kind: "created" });
    expect(mocks.checkPrepkitRateLimit).toHaveBeenCalledWith(
      "prepkit.submissions.create",
      { ip: null, subject: null },
    );
    expect(mocks.verifyBotToken).toHaveBeenCalledWith(undefined, {
      remoteip: undefined,
    });
  });

  it("masks unexpected failures", async () => {
    mocks.submissionByStatusToken.mockRejectedValue(
      new Error("private detail"),
    );
    await expect(
      submissionsRouter.createCaller(context("ar")).status({ token: TOKEN }),
    ).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: translateError("internal", "ar"),
    });
  });

  it("returns a privacy-bounded duplicate hint and rate-limits lookups", async () => {
    mocks.submissionDuplicateHint.mockResolvedValue({
      kind: "listing",
      slug: "synthetic-guide",
      title: "Synthetic guide",
    });
    const caller = submissionsRouter.createCaller(context("ar"));
    await expect(
      caller.duplicateHint({ url: "https://example.invalid/guide" }),
    ).resolves.toEqual({
      kind: "listing",
      slug: "synthetic-guide",
      title: "Synthetic guide",
    });
    expect(mocks.checkGrowthRateLimit).toHaveBeenCalledWith(
      "prepkit.submissions.duplicate",
      { ip: "198.51.100.24", subject: null },
    );
    expect(mocks.submissionDuplicateHint).toHaveBeenCalledWith(
      expect.anything(),
      "https://example.invalid/guide",
    );

    mocks.checkGrowthRateLimit.mockResolvedValue({ ok: false });
    await expect(
      caller.duplicateHint({ url: "https://example.invalid/other" }),
    ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    await expect(caller.duplicateHint({ url: "short" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });

  it("checks a badge by private token and maps bounded failures", async () => {
    const caller = submissionsRouter.createCaller(context("ar"));
    await expect(caller.verifyBadge({ token: TOKEN })).resolves.toMatchObject({
      status: "passed",
    });
    expect(mocks.checkGrowthRateLimit).toHaveBeenCalledWith(
      "prepkit.submissions.badge",
      {
        ip: "198.51.100.24",
        subject: expect.stringMatching(/^[0-9a-f]{64}$/),
      },
    );
    expect(mocks.checkBadgeForStatusToken).toHaveBeenCalledWith(
      expect.anything(),
      TOKEN,
    );

    mocks.checkBadgeForStatusToken.mockRejectedValueOnce(
      new Error("submission_not_found"),
    );
    await expect(caller.verifyBadge({ token: TOKEN })).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: translateError("badgeCheckUnavailable", "ar"),
    });
    mocks.checkBadgeForStatusToken.mockRejectedValueOnce(new Error("private"));
    await expect(caller.verifyBadge({ token: TOKEN })).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
    });
    mocks.checkGrowthRateLimit.mockResolvedValue({ ok: false });
    await expect(caller.verifyBadge({ token: TOKEN })).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
    await expect(caller.verifyBadge({ token: "short" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });
});
