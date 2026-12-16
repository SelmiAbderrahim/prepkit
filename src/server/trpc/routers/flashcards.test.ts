import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  progress: vi.fn(),
  mark: vi.fn(),
  merge: vi.fn(),
  limit: vi.fn(async () => ({ ok: true })),
}));

vi.mock("@/server/prepkit/flashcards", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/prepkit/flashcards")>();
  return {
    ...actual,
    flashcardProgressFor: mocks.progress,
    markFlashcard: mocks.mark,
    mergeGuestFlashcards: mocks.merge,
  };
});
vi.mock("@/server/prepkit/rate-limits", () => ({
  checkPrepkitRateLimit: mocks.limit,
}));

import { type ErrorKey, translateError } from "@/lib/i18n/errors";
import { FlashcardError } from "@/server/prepkit/flashcards";

import type { Context } from "../context";
import { flashcardsRouter } from "./flashcards";

/**
 * Prompt 68: `flashcards.*` router contract. Services are stubbed; the
 * database contract (version checks, replay, merge, isolation) is in
 * `src/server/db/prepkit-flashcards.integration.test.ts`.
 */
const USER = "68400000-0000-4000-8000-000000000001";
const OTHER = "68400000-0000-4000-8000-000000000002";

function context(
  locale: "en" | "ar" = "en",
  user: string | null = USER,
): Context {
  return {
    db: {} as Context["db"],
    session: user
      ? ({
          user: { id: user },
          session: { expiresAt: new Date("2099-01-01T00:00:00.000Z") },
        } as Context["session"])
      : null,
    locale,
    t: (key: ErrorKey) => translateError(key, locale),
    ip: "203.0.113.68",
  };
}

const mark = {
  slug: "python-gil-and-threads",
  status: "review",
  expectedVersion: 0,
  requestId: "flashcard-mark-0001",
};
const entry = (index: number) => ({
  slug: `question-${index}`,
  status: "known",
  reviewCount: 1,
  updatedAt: "2026-12-13T10:00:00.000Z",
});

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.limit.mockResolvedValue({ ok: true });
  mocks.progress.mockResolvedValue([]);
  mocks.mark.mockResolvedValue({
    slug: mark.slug,
    status: "review",
    reviewCount: 1,
    version: 1,
    updatedAt: "2026-12-13T10:00:00.000Z",
  });
  mocks.merge.mockResolvedValue({ merged: 1, kept: 0, skipped: 0 });
});

describe("prompt 68 flashcards router", () => {
  it("rejects every procedure without a session, translated", async () => {
    const caller = flashcardsRouter.createCaller(context("ar", null));
    for (const call of [
      () => caller.progress({ slugs: [] }),
      () => caller.mark(mark),
      () => caller.mergeGuest({ requestId: "flashcard-merge-1", entries: [] }),
    ])
      await expect(call()).rejects.toMatchObject({
        code: "UNAUTHORIZED",
        message: translateError("unauthorized", "ar"),
      });
    expect(mocks.progress).not.toHaveBeenCalled();
    expect(mocks.mark).not.toHaveBeenCalled();
    expect(mocks.merge).not.toHaveBeenCalled();
  });

  it("scopes every call to the session user and never accepts a user id", async () => {
    const caller = flashcardsRouter.createCaller(context());
    await caller.progress({ slugs: ["a-question"] });
    expect(mocks.progress).toHaveBeenCalledWith(expect.anything(), USER, [
      "a-question",
    ]);
    await caller.mark(mark);
    expect(mocks.mark).toHaveBeenCalledWith(expect.anything(), USER, mark);
    await caller.mergeGuest({
      requestId: "flashcard-merge-1",
      entries: [entry(1)],
    });
    expect(mocks.merge).toHaveBeenCalledWith(
      expect.anything(),
      USER,
      "flashcard-merge-1",
      [entry(1)],
    );
    // A crafted request naming another member is refused before any read.
    await expect(
      caller.mark({ ...mark, userId: OTHER } as never),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: translateError("flashcardValidation", "en"),
    });
    await expect(
      caller.progress({ slugs: [], userId: OTHER } as never),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.mark).toHaveBeenCalledTimes(1);
  });

  it("maps an unapproved or unknown question to a translated NOT_FOUND", async () => {
    mocks.mark.mockRejectedValue(new FlashcardError("NOT_FOUND"));
    await expect(
      flashcardsRouter.createCaller(context("ar")).mark(mark),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: translateError("flashcardNotFound", "ar"),
    });
  });

  it("maps a version conflict to a translated CONFLICT", async () => {
    mocks.mark.mockRejectedValue(new FlashcardError("CONFLICT"));
    await expect(
      flashcardsRouter.createCaller(context()).mark(mark),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: translateError("flashcardConflict", "en"),
    });
  });

  it("passes a replayed mark through unchanged (the service makes it a no-op)", async () => {
    const caller = flashcardsRouter.createCaller(context());
    const first = await caller.mark(mark);
    const second = await caller.mark(mark);
    expect(second).toEqual(first);
    expect(mocks.mark.mock.calls[0]).toEqual(mocks.mark.mock.calls[1]);
  });

  it("replays a merge by request id and refuses a changed payload", async () => {
    const caller = flashcardsRouter.createCaller(context());
    await caller.mergeGuest({
      requestId: "flashcard-merge-1",
      entries: [entry(1)],
    });
    mocks.merge.mockRejectedValueOnce(new FlashcardError("CONFLICT"));
    await expect(
      caller.mergeGuest({ requestId: "flashcard-merge-1", entries: [] }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("bounds every input: 60 slugs, 500 merge entries, known statuses", async () => {
    const caller = flashcardsRouter.createCaller(context());
    await expect(
      caller.progress({
        slugs: Array.from({ length: 61 }, (_, i) => `question-${i}`),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await caller.progress({
      slugs: Array.from({ length: 60 }, (_, i) => `question-${i}`),
    });
    await expect(
      caller.mergeGuest({
        requestId: "flashcard-merge-1",
        entries: Array.from({ length: 501 }, (_, i) => entry(i)),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await caller.mergeGuest({
      requestId: "flashcard-merge-2",
      entries: Array.from({ length: 500 }, (_, i) => entry(i)),
    });
    for (const bad of [
      { ...mark, status: "maybe" },
      { ...mark, slug: "../other" },
      { ...mark, expectedVersion: -1 },
      { ...mark, requestId: "short" },
    ])
      await expect(caller.mark(bad as never)).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    await expect(
      caller.mergeGuest({
        requestId: "flashcard-merge-3",
        entries: [{ ...entry(1), updatedAt: "yesterday" }],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("refuses when the rate limit is spent", async () => {
    mocks.limit.mockResolvedValue({ ok: false });
    await expect(
      flashcardsRouter.createCaller(context()).mark(mark),
    ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(mocks.mark).not.toHaveBeenCalled();
  });

  it("never leaks a database error", async () => {
    mocks.progress.mockRejectedValue(new Error("relation does not exist"));
    await expect(
      flashcardsRouter.createCaller(context()).progress({ slugs: ["a"] }),
    ).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: translateError("internal", "en"),
    });
  });
});
