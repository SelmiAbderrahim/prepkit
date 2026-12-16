import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  companiesByPolicy: vi.fn(),
  companyBySlug: vi.fn(),
  questionBySlug: vi.fn(),
  questionIndex: vi.fn(),
  questionCatalog: vi.fn(),
  questionCatalogFacets: vi.fn(),
  randomCatalogQuestion: vi.fn(),
  practiceQuestion: vi.fn(),
  recentPracticeQuestionIds: vi.fn(),
  writeEditorial: vi.fn(),
  checkPrepkitRateLimit: vi.fn(),
}));

vi.mock("@/server/prepkit/company-questions", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/prepkit/company-questions")>();
  return { ...actual, ...mocks };
});
vi.mock("@/server/prepkit/rate-limits", () => ({
  checkPrepkitRateLimit: mocks.checkPrepkitRateLimit,
}));
vi.mock("@/server/prepkit/interview", () => ({
  recentPracticeQuestionIds: mocks.recentPracticeQuestionIds,
}));

import { type ErrorKey, translateError } from "@/lib/i18n/errors";
import { EditorialError } from "@/server/prepkit/company-questions";
import type { Context } from "../context";
import { companyQuestionsRouter } from "./company-questions";

const USER_ID = "16000000-0000-4000-8000-000000000010";
const ENTITY_ID = "16000000-0000-4000-8000-000000000011";

function context(
  locale: "en" | "ar" = "en",
  session: Context["session"] = {
    user: { id: USER_ID },
    session: { expiresAt: new Date("2099-01-01T00:00:00.000Z") },
  } as Context["session"],
): Context {
  return {
    db: {} as Context["db"],
    session,
    locale,
    ip: "203.0.113.16",
    t: (key: ErrorKey) => translateError(key, locale),
  };
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.checkPrepkitRateLimit.mockResolvedValue({
    ok: true,
    remaining: 29,
    retryAfterMs: 0,
  });
  mocks.companiesByPolicy.mockResolvedValue([]);
  mocks.companyBySlug.mockResolvedValue({ slug: "router-company" });
  mocks.questionBySlug.mockResolvedValue({ slug: "router-question" });
  mocks.questionIndex.mockResolvedValue([]);
  mocks.writeEditorial.mockResolvedValue({ id: ENTITY_ID, replayed: false });
});

describe("company/question public API", () => {
  it("delegates all public reads with defaults, filters, and no session", async () => {
    const caller = companyQuestionsRouter.createCaller(context("en", null));
    await caller.companyBySlug({ slug: "router-company" });
    await caller.companies(undefined as never);
    await caller.companies({ allowsAI: "yes", query: "router", limit: 3 });
    await caller.questionBySlug({ slug: "router-question" });
    await caller.questionsByTopic({ topicId: "arrays" });
    await caller.questionsByPattern({
      patternId: "two-pointers",
      query: "sum",
      limit: 4,
    });
    expect(mocks.companyBySlug).toHaveBeenCalledWith(
      expect.anything(),
      "router-company",
    );
    expect(mocks.companiesByPolicy).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      undefined,
      "",
      50,
    );
    expect(mocks.companiesByPolicy).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      "yes",
      "router",
      3,
    );
    expect(mocks.questionBySlug).toHaveBeenCalledWith(
      expect.anything(),
      "router-question",
    );
    expect(mocks.questionIndex).toHaveBeenNthCalledWith(1, expect.anything(), {
      topicId: "arrays",
      limit: 50,
    });
    expect(mocks.questionIndex).toHaveBeenNthCalledWith(2, expect.anything(), {
      patternId: "two-pointers",
      query: "sum",
      limit: 4,
    });
  });

  it("localizes strict Zod failures in English and Arabic", async () => {
    await expect(
      companyQuestionsRouter
        .createCaller(context("en", null))
        .companies({ limit: 0 }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: translateError("editorialValidation", "en"),
    });
    await expect(
      companyQuestionsRouter
        .createCaller(context("ar", null))
        .companyBySlug({ slug: "Bad Slug" }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: translateError("editorialValidation", "ar"),
    });
  });

  it.each([
    ["BAD_REQUEST", "editorialValidation"],
    ["FORBIDDEN", "editorialForbidden"],
    ["NOT_FOUND", "editorialNotFound"],
    ["CONFLICT", "editorialConflict"],
  ] as const)("maps %s service errors", async (code, key) => {
    mocks.companiesByPolicy.mockRejectedValue(new EditorialError(code));
    await expect(
      companyQuestionsRouter.createCaller(context("ar", null)).companies({}),
    ).rejects.toMatchObject({ code, message: translateError(key, "ar") });
  });

  it("preserves tRPC validation errors and masks unexpected failures", async () => {
    await expect(
      companyQuestionsRouter
        .createCaller(context("en", null))
        .questionsByTopic({ topicId: "" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    mocks.questionBySlug.mockRejectedValue(
      new Error("private database detail"),
    );
    await expect(
      companyQuestionsRouter
        .createCaller(context("ar", null))
        .questionBySlug({ slug: "router-question" }),
    ).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: translateError("internal", "ar"),
    });
  });
});

describe("public question catalog (prompt 61 P2.3)", () => {
  const MEMBER = {
    user: { id: USER_ID },
    session: { expiresAt: new Date("2099-01-01T00:00:00.000Z") },
  } as Context["session"];

  beforeEach(() => {
    mocks.questionCatalog.mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 24,
      pageCount: 0,
    });
    mocks.questionCatalogFacets.mockResolvedValue({ total: 0 });
    mocks.randomCatalogQuestion.mockResolvedValue({ kind: "empty" });
    mocks.practiceQuestion.mockResolvedValue({ status: "unavailable" });
    mocks.recentPracticeQuestionIds.mockResolvedValue([ENTITY_ID]);
  });

  it("delegates validated filters and a bounded page without a session", async () => {
    const caller = companyQuestionsRouter.createCaller(context("en", null));
    await caller.questionCatalog(undefined as never);
    await caller.questionCatalog({
      mode: "technical",
      company: "router-company",
      difficulty: "hard",
      topic: "graphs",
      page: 3,
    });
    await caller.questionFacets();
    await caller.practiceQuestion({ slug: "router-question" });
    expect(mocks.questionCatalog).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      {
        page: 1,
      },
    );
    expect(mocks.questionCatalog).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      {
        mode: "technical",
        company: "router-company",
        difficulty: "hard",
        topic: "graphs",
        page: 3,
      },
    );
    expect(mocks.practiceQuestion).toHaveBeenCalledWith(
      expect.anything(),
      "router-question",
      "en",
    );
  });

  it("passes the P1-5 title search and around id to the catalog and Random", async () => {
    const caller = companyQuestionsRouter.createCaller(context("en", null));
    await caller.questionCatalog({
      mode: "technical",
      query: "  two sum ",
      around: ENTITY_ID,
    });
    expect(mocks.questionCatalog).toHaveBeenCalledWith(expect.anything(), {
      mode: "technical",
      query: "two sum",
      around: ENTITY_ID,
      page: 1,
    });
    await caller.randomQuestion({ mode: "technical", query: "sum" });
    expect(mocks.randomCatalogQuestion).toHaveBeenCalledWith(
      expect.anything(),
      { mode: "technical", query: "sum" },
      [],
    );
    for (const input of [
      { query: "x".repeat(121) },
      { around: "not-a-uuid" },
      { query: 4 },
    ])
      await expect(
        caller.questionCatalog(input as never),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller.randomQuestion({ around: ENTITY_ID } as never),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("rejects malicious filters, pages and slugs before any read", async () => {
    const caller = companyQuestionsRouter.createCaller(context("ar", null));
    for (const input of [
      { page: 0 },
      { page: 101 },
      { mode: "admin" },
      { topic: "' or 1=1 --" },
      { difficulty: "extreme" },
      { company: "Bad Company" },
      { status: "pending" },
    ])
      await expect(
        caller.questionCatalog(input as never),
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: translateError("editorialValidation", "ar"),
      });
    await expect(
      caller.randomQuestion({ mode: "technical", page: 2 } as never),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller.practiceQuestion({ slug: "../etc" } as never),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.questionCatalog).not.toHaveBeenCalled();
    expect(mocks.randomCatalogQuestion).not.toHaveBeenCalled();
    expect(mocks.practiceQuestion).not.toHaveBeenCalled();
  });

  it("excludes a signed-in member's last 40 questions from Random, and nothing for visitors", async () => {
    await companyQuestionsRouter
      .createCaller(context("en", null))
      .randomQuestion({ mode: "behavioral" });
    expect(mocks.recentPracticeQuestionIds).not.toHaveBeenCalled();
    expect(mocks.randomCatalogQuestion).toHaveBeenLastCalledWith(
      expect.anything(),
      { mode: "behavioral" },
      [],
    );
    await companyQuestionsRouter
      .createCaller(context("en", MEMBER))
      .randomQuestion(undefined as never);
    expect(mocks.recentPracticeQuestionIds).toHaveBeenCalledWith(
      USER_ID,
      expect.anything(),
    );
    expect(mocks.randomCatalogQuestion).toHaveBeenLastCalledWith(
      expect.anything(),
      {},
      [ENTITY_ID],
    );
    // An expired session is treated as a visitor.
    mocks.recentPracticeQuestionIds.mockClear();
    await companyQuestionsRouter
      .createCaller(
        context("en", {
          user: { id: USER_ID },
          session: { expiresAt: new Date("2000-01-01T00:00:00.000Z") },
        } as Context["session"]),
      )
      .randomQuestion({});
    expect(mocks.recentPracticeQuestionIds).not.toHaveBeenCalled();
  });

  it("maps unexpected read failures to a generic error", async () => {
    mocks.questionCatalog.mockRejectedValue(new Error("relation secret_table"));
    await expect(
      companyQuestionsRouter
        .createCaller(context("en", null))
        .questionCatalog({}),
    ).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: translateError("internal", "en"),
    });
  });
});
