import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  check: vi.fn(),
  models: vi.fn(),
  create: vi.fn(),
  read: vi.fn(),
  prepare: vi.fn(),
  complete: vi.fn(),
  release: vi.fn(),
  finish: vi.fn(),
  delete: vi.fn(),
}));
vi.mock("@/lib/rate-limit", () => ({ check: mocks.check }));
vi.mock("@/server/prepkit/interview-providers", () => ({
  eligibleInterviewModels: mocks.models,
}));
vi.mock("@/server/prepkit/interview", async (original) => {
  const actual = await original<typeof import("@/server/prepkit/interview")>();
  return {
    ...actual,
    createInterview: mocks.create,
    readInterview: mocks.read,
    prepareInterview: mocks.prepare,
    completeInterviewTurn: mocks.complete,
    releaseInterviewTurn: mocks.release,
    finishInterview: mocks.finish,
    deleteInterview: mocks.delete,
  };
});

import { type ErrorKey, translateError } from "@/lib/i18n/errors";
import { InterviewError } from "@/server/prepkit/interview";
import type { Context } from "../context";
import { interviewRouter } from "./interview";

const userId = "28000000-0000-4000-8000-000000000099";
const sessionId = "11111111-1111-4111-8111-111111111111";
const requestId = "22222222-2222-4222-8222-222222222222";
const createInput = {
  requestId,
  mode: "technical" as const,
  persona: "neutral" as const,
  language: "en" as const,
  companyId: null,
  provider: "openrouter" as const,
  model: "recorded/text",
};
const report = {
  correctness: {
    status: "not_assessed" as const,
    score: null,
    evidence: [],
    tips: [],
  },
  communication: {
    status: "not_assessed" as const,
    score: null,
    evidence: [],
    tips: [],
  },
  tradeoffs: {
    status: "not_assessed" as const,
    score: null,
    evidence: [],
    tips: [],
  },
  ai_fluency: {
    status: "not_assessed" as const,
    score: null,
    evidence: [],
    tips: [],
  },
  notAssessed: [
    "correctness",
    "communication",
    "tradeoffs",
    "ai_fluency",
  ] as const,
};

function context(
  locale: "en" | "ar" = "en",
  ip: string | undefined = "203.0.113.28",
): Context {
  return {
    db: {} as Context["db"],
    locale,
    ip,
    t: (key: ErrorKey) => translateError(key, locale),
    session: {
      user: { id: userId, email: "member@example.invalid" },
      session: { expiresAt: new Date("2099-01-01") },
    } as Context["session"],
  };
}

// P2.4: the router returns the shared eligible catalog unchanged.
const catalog = {
  models: [
    {
      id: "recorded/text",
      label: "Recorded: Text",
      inputPricePer1k: "0.001",
      outputPricePer1k: "0.002",
      contextLength: 8192,
      outputLimit: "max_tokens",
      recommended: false,
    },
  ],
  stale: false,
  fetchedAt: "2026-10-03T00:00:00.000Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.check.mockResolvedValue({ ok: true, retryAfterMs: 0 });
  for (const fn of Object.values(mocks))
    if (fn !== mocks.check) fn.mockResolvedValue({ ok: true });
  mocks.models.mockResolvedValue(catalog);
});

describe("interview router", () => {
  it("routes every protected operation using only the session member", async () => {
    const caller = interviewRouter.createCaller(context());
    await expect(caller.models()).resolves.toEqual(catalog);
    await caller.create(createInput);
    await caller.read({ sessionId });
    await caller.prepare({ sessionId, requestId, content: "answer" });
    await caller.complete({ sessionId, requestId, content: "question?" });
    await caller.release({ sessionId, requestId });
    await caller.finish({ sessionId, report });
    await caller.delete({ sessionId });
    for (const fn of [
      mocks.create,
      mocks.read,
      mocks.prepare,
      mocks.complete,
      mocks.release,
      mocks.finish,
      mocks.delete,
    ])
      expect(fn.mock.calls[0]?.[0]).toBe(userId);
    expect(mocks.check).toHaveBeenCalledWith(
      "prepkit.interview.member",
      userId,
      { limit: 30, windowMs: 60000 },
    );
    expect(mocks.check).toHaveBeenCalledWith(
      "prepkit.interview.ip",
      "203.0.113.28",
      { limit: 60, windowMs: 60000 },
    );
  });

  it("does not create an IP bucket when no trusted IP exists", async () => {
    await interviewRouter.createCaller(context("en", "")).read({ sessionId });
    expect(mocks.check).toHaveBeenCalledTimes(1);
  });

  it.each([
    "create",
    "read",
    "prepare",
    "complete",
    "release",
    "finish",
    "delete",
  ] as const)("returns localized strict validation for %s", async (name) => {
    const caller = interviewRouter.createCaller(context("ar"));
    await expect(
      (caller[name] as (input: unknown) => Promise<unknown>)({
        providerKey: "synthetic",
        extra: true,
      }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "تحقق من إعدادات التدريب والنموذج والرسالة.",
    });
  });

  it("returns typed localized member and IP rate limits", async () => {
    mocks.check.mockResolvedValueOnce({ ok: false, retryAfterMs: 2500 });
    await expect(
      interviewRouter.createCaller(context("ar")).read({ sessionId }),
    ).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
      cause: expect.objectContaining({ message: "RATE_LIMITED", limit: 30 }),
    });
    mocks.check
      .mockResolvedValueOnce({ ok: true, retryAfterMs: 0 })
      .mockResolvedValueOnce({ ok: false, retryAfterMs: 1000 });
    await expect(
      interviewRouter.createCaller(context()).read({ sessionId }),
    ).rejects.toMatchObject({ cause: expect.objectContaining({ limit: 60 }) });
  });

  it("normalizes rate-limit infrastructure failures without exposing causes", async () => {
    mocks.check.mockRejectedValue(new Error("synthetic private redis detail"));
    await expect(
      interviewRouter.createCaller(context()).read({ sessionId }),
    ).rejects.toMatchObject({
      code: "SERVICE_UNAVAILABLE",
      message: translateError("interviewProviderUnavailable", "en"),
    });
  });

  it.each([
    [
      new InterviewError("NOT_FOUND", "interviewNotFound"),
      "NOT_FOUND",
      "interviewNotFound",
    ],
    [
      new InterviewError("CONFLICT", "interviewConflict"),
      "CONFLICT",
      "interviewConflict",
    ],
    [
      new Error("private provider response"),
      "SERVICE_UNAVAILABLE",
      "interviewProviderUnavailable",
    ],
  ] as const)("maps safe workflow errors", async (error, code, key) => {
    mocks.read.mockRejectedValue(error);
    await expect(
      interviewRouter.createCaller(context()).read({ sessionId }),
    ).rejects.toMatchObject({
      code,
      message: translateError(key as ErrorKey, "en"),
    });
  });
});
