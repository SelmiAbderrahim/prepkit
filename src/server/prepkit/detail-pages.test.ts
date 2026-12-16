import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listingBySlug: vi.fn(),
  searchListings: vi.fn(),
  questionBySlug: vi.fn(),
  questionIndex: vi.fn(),
  directoryIndex: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));
vi.mock("@/server/prepkit/listing-search", () => ({
  listingBySlug: mocks.listingBySlug,
  searchListings: mocks.searchListings,
}));
vi.mock("@/server/prepkit/company-questions", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/prepkit/company-questions")>();
  return {
    ...actual,
    questionBySlug: mocks.questionBySlug,
    questionIndex: mocks.questionIndex,
  };
});
vi.mock("./directory-pages", () => ({ directoryIndex: mocks.directoryIndex }));
vi.mock("@/server/db/client", () => ({ db: { fixture: true } }));

import { EditorialError } from "./company-questions";
import {
  guardDetailRequest,
  readListingDetail,
  readQuestionDetail,
} from "./detail-pages";
import { ListingError } from "./listings";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.directoryIndex.mockResolvedValue([
    {
      family: "best",
      slug: "fixture-parent",
      editorial: { copies: { en: { title: "Fixture parent" } } },
      listings: [{ slug: "listing-ok" }],
      questions: [{ slug: "question-ok" }],
    },
    {
      family: "topic",
      slug: "other",
      editorial: { copies: {} },
      listings: [],
      questions: [],
    },
  ]);
  mocks.listingBySlug.mockResolvedValue({
    id: "listing-id",
    slug: "listing-ok",
  });
  mocks.searchListings.mockResolvedValue({ items: [{ id: "related" }] });
  mocks.questionBySlug.mockResolvedValue({
    id: "question-id",
    slug: "question-ok",
    topicId: "arrays",
  });
  mocks.questionIndex.mockResolvedValue([
    { id: "question-id" },
    { id: "related-1" },
    { id: "related-2" },
    { id: "related-3" },
    { id: "related-4" },
    { id: "related-5" },
    { id: "related-6" },
    { id: "related-7" },
  ]);
});

describe("detail-page approved read models", () => {
  it("composes listing related items and localized parents", async () => {
    await expect(readListingDetail("listing-ok")).resolves.toEqual({
      listing: { id: "listing-id", slug: "listing-ok" },
      related: [{ id: "related" }],
      parents: [
        {
          path: "/best/fixture-parent",
          titles: { en: "Fixture parent" },
        },
      ],
      // No topic with a practice mode: no "Practice this topic" target.
      practice: null,
    });
    expect(mocks.searchListings).toHaveBeenCalledWith(
      expect.anything(),
      // Prompt 62 P1-25: related resources are curated picks.
      { query: "", limit: 6, picks: { freeOnly: false } },
      "listing-id",
    );
  });

  it("composes at most six same-topic questions without the current item", async () => {
    const result = await readQuestionDetail("question-ok");
    expect(result?.related.map((item) => item.id)).toEqual([
      "related-1",
      "related-2",
      "related-3",
      "related-4",
      "related-5",
      "related-6",
    ]);
    expect(result?.parents[0]?.path).toBe("/best/fixture-parent");
    expect(mocks.questionIndex).toHaveBeenCalledWith(expect.anything(), {
      topicId: "arrays",
      limit: 7,
    });
  });

  it("maps only service not-found errors to null and rethrows other failures", async () => {
    mocks.listingBySlug.mockRejectedValueOnce(new ListingError("NOT_FOUND"));
    await expect(readListingDetail("listing-missing")).resolves.toBeNull();
    mocks.listingBySlug.mockRejectedValueOnce(new ListingError("FORBIDDEN"));
    await expect(readListingDetail("listing-private")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    mocks.questionBySlug.mockRejectedValueOnce(new EditorialError("NOT_FOUND"));
    await expect(readQuestionDetail("question-missing")).resolves.toBeNull();
    mocks.questionBySlug.mockRejectedValueOnce(new Error("database"));
    await expect(readQuestionDetail("question-error")).rejects.toThrow(
      "database",
    );
  });
});

describe("detail request guard", () => {
  it("passes unrelated and approved routes", async () => {
    await expect(guardDetailRequest(null)).resolves.toBeUndefined();
    await expect(guardDetailRequest("/en/browse")).resolves.toBeUndefined();
    await expect(
      guardDetailRequest("/en/listings/listing-ok?from=parent"),
    ).resolves.toBeUndefined();
    await expect(
      guardDetailRequest("/ar/questions/question-ok/"),
    ).resolves.toBeUndefined();
  });

  it("404s malformed encoding and unpublished detail slugs", async () => {
    await expect(guardDetailRequest("/en/listings/%E0%A4%A")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    mocks.listingBySlug.mockRejectedValueOnce(new ListingError("NOT_FOUND"));
    await expect(
      guardDetailRequest("/en/listings/guard-missing"),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("targets practice at the first listing topic with a mode (prompt 61 P3.12)", async () => {
    mocks.listingBySlug.mockResolvedValue({
      id: "listing-id",
      slug: "listing-ok",
      tags: ["company-ai-use-policies", "graphs"],
    });
    mocks.questionIndex.mockResolvedValue([{ slug: "course-schedule" }]);
    const result = await readListingDetail("listing-practice");
    expect(result?.practice).toEqual({
      mode: "technical",
      topicId: "graphs",
      questionSlug: "course-schedule",
    });
    expect(mocks.questionIndex).toHaveBeenLastCalledWith(expect.anything(), {
      topicId: "graphs",
      limit: 1,
    });
    mocks.questionIndex.mockResolvedValue([]);
    expect((await readListingDetail("listing-picker"))?.practice).toEqual({
      mode: "technical",
      topicId: "graphs",
      questionSlug: null,
    });
  });
});
