import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listingBySlug: vi.fn(),
  searchListings: vi.fn(),
  writeListing: vi.fn(),
  checkPrepkitRateLimit: vi.fn(),
  upvoteState: vi.fn(),
  setUpvote: vi.fn(),
}));

vi.mock("@/server/prepkit/listing-search", () => ({
  listingBySlug: mocks.listingBySlug,
  searchListings: mocks.searchListings,
}));
vi.mock("@/server/prepkit/listings", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/prepkit/listings")>();
  return { ...actual, writeListing: mocks.writeListing };
});
vi.mock("@/server/prepkit/rate-limits", () => ({
  checkPrepkitRateLimit: mocks.checkPrepkitRateLimit,
}));
vi.mock("@/server/prepkit/member-actions", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/prepkit/member-actions")>();
  return {
    ...actual,
    upvoteState: mocks.upvoteState,
    setUpvote: mocks.setUpvote,
  };
});

import { type ErrorKey, translateError } from "@/lib/i18n/errors";
import { ListingError } from "@/server/prepkit/listings";
import type { Context } from "../context";
import { listingsRouter } from "./listings";

const USER_ID = "14000000-0000-4000-8000-000000000010";
const LISTING_ID = "14000000-0000-4000-8000-000000000011";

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
    ip: "203.0.113.14",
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
  mocks.searchListings.mockResolvedValue({
    items: [],
    facets: [],
    total: 0,
    nextCursor: null,
  });
  mocks.listingBySlug.mockResolvedValue({
    id: LISTING_ID,
    slug: "router-fixture",
  });
  mocks.writeListing.mockResolvedValue({
    id: LISTING_ID,
    version: 1,
    status: "pending",
  });
  mocks.upvoteState.mockResolvedValue({ upvoted: false, upvotes: 3 });
  mocks.setUpvote.mockResolvedValue({ upvoted: true, upvotes: 4 });
});

describe("listing member upvotes", () => {
  it("scopes reads and idempotent desired-state writes to the session member", async () => {
    const caller = listingsRouter.createCaller(context("en"));
    await expect(
      caller.upvoteState({ listingId: LISTING_ID }),
    ).resolves.toEqual({
      upvoted: false,
      upvotes: 3,
    });
    await expect(
      caller.setUpvote({ listingId: LISTING_ID, upvoted: true }),
    ).resolves.toEqual({ upvoted: true, upvotes: 4 });
    expect(mocks.upvoteState).toHaveBeenCalledWith(
      expect.anything(),
      USER_ID,
      LISTING_ID,
    );
    expect(mocks.setUpvote).toHaveBeenCalledWith(expect.anything(), USER_ID, {
      listingId: LISTING_ID,
      upvoted: true,
    });
    expect(mocks.checkPrepkitRateLimit).toHaveBeenCalledWith(
      "prepkit.members.upvote",
      { ip: "203.0.113.14", subject: USER_ID },
    );
  });

  it("rejects guests, strict malformed input and rate-limit excess", async () => {
    await expect(
      listingsRouter
        .createCaller(context("en", null))
        .upvoteState({ listingId: LISTING_ID }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    const caller = listingsRouter.createCaller(context("ar"));
    await expect(
      caller.setUpvote({ listingId: "bad", upvoted: true }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: translateError("listingValidation", "ar"),
    });
    mocks.checkPrepkitRateLimit.mockResolvedValue({
      ok: false,
      remaining: 0,
      retryAfterMs: 60_000,
    });
    await expect(
      caller.setUpvote({ listingId: LISTING_ID, upvoted: true }),
    ).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
      message: translateError("memberActionRateLimit", "ar"),
    });
  });

  it.each(["NOT_FOUND", "CONFLICT"] as const)(
    "localizes the %s member-action failure",
    async (code) => {
      const { MemberActionError } = await import(
        "@/server/prepkit/member-actions"
      );
      mocks.upvoteState.mockRejectedValue(new MemberActionError(code));
      await expect(
        listingsRouter
          .createCaller(context("ar"))
          .upvoteState({ listingId: LISTING_ID }),
      ).rejects.toMatchObject({
        code,
        message: translateError(
          code === "NOT_FOUND"
            ? "memberActionNotFound"
            : "memberActionConflict",
          "ar",
        ),
      });
    },
  );
});

describe("listing public procedures", () => {
  it("parses defaults and delegates every public read with no account", async () => {
    const caller = listingsRouter.createCaller(context("en", null));
    await expect(caller.search(undefined as never)).resolves.toMatchObject({
      total: 0,
    });
    expect(mocks.searchListings).toHaveBeenLastCalledWith(expect.anything(), {
      query: "",
      limit: 20,
    });
    await caller.detail({ slug: "router-fixture" });
    expect(mocks.listingBySlug).toHaveBeenCalledWith(
      expect.anything(),
      "router-fixture",
    );
    await caller.related({ slug: "router-fixture", limit: 4 });
    expect(mocks.searchListings).toHaveBeenLastCalledWith(
      expect.anything(),
      { query: "", limit: 4 },
      LISTING_ID,
    );
    await caller.byCategory({ category: "algorithms" });
    expect(mocks.searchListings).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ category: ["algorithms"] }),
    );
    await caller.byType({ type: "book" });
    expect(mocks.searchListings).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ type: ["book"] }),
    );
  });

  it("returns the same results in English and Arabic contexts", async () => {
    mocks.searchListings.mockResolvedValue({
      items: [{ id: LISTING_ID, slug: "router-fixture" }],
      facets: [],
      total: 1,
      nextCursor: null,
    });
    const en = await listingsRouter
      .createCaller(context("en", null))
      .search({});
    const ar = await listingsRouter
      .createCaller(context("ar", null))
      .search({});
    expect(ar).toEqual(en);
  });

  it("localizes strict validation errors in English and Arabic", async () => {
    await expect(
      listingsRouter.createCaller(context("en", null)).search({ limit: 0 }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Check the listing details and try again.",
    });
    await expect(
      listingsRouter
        .createCaller(context("ar", null))
        .detail({ slug: "Not Valid" }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: translateError("listingValidation", "ar"),
    });
  });

  it.each([
    ["BAD_REQUEST", "listingValidation"],
    ["NOT_FOUND", "listingNotFound"],
    ["FORBIDDEN", "listingForbidden"],
    ["CONFLICT", "listingConflict"],
  ] as const)(
    "maps %s service failures to translated errors",
    async (code, key) => {
      mocks.searchListings.mockRejectedValue(new ListingError(code));
      await expect(
        listingsRouter.createCaller(context("ar", null)).search({}),
      ).rejects.toMatchObject({ code, message: translateError(key, "ar") });
    },
  );

  it("preserves tRPC errors and masks unexpected failures", async () => {
    const validation = listingsRouter
      .createCaller(context("en", null))
      .search({ unexpected: true } as never);
    await expect(validation).rejects.toMatchObject({ code: "BAD_REQUEST" });
    mocks.searchListings.mockRejectedValue(
      new Error("private database detail"),
    );
    await expect(
      listingsRouter.createCaller(context("ar", null)).search({}),
    ).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: "حدث خطأ ما. يرجى المحاولة مرة أخرى.",
    });
  });
});
