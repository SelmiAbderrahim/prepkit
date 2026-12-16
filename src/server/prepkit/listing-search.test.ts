import { listingSearch } from "@/lib/prepkit/listings";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

import { listingBySlug, searchListings } from "./listing-search";

function databaseWithResults(results: unknown[]) {
  const execute = vi.fn();
  for (const result of results) execute.mockResolvedValueOnce(result);
  return {
    execute,
    database: {
      transaction: (callback: (tx: { execute: typeof execute }) => unknown) =>
        callback({ execute }),
    },
  };
}

describe("listing search defensive contracts", () => {
  it("rejects a malformed opaque cursor before issuing search queries", async () => {
    const { database, execute } = databaseWithResults([[{ revision: "7" }]]);
    await expect(
      searchListings(database as never, {
        query: "",
        limit: 20,
        cursor: "not-json",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("fails loudly when the listing revision singleton is missing", async () => {
    const search = databaseWithResults([[]]);
    await expect(
      searchListings(search.database as never, { query: "", limit: 20 }),
    ).rejects.toThrow("Missing listing revision");

    const detail = databaseWithResults([[]]);
    await expect(
      listingBySlug(detail.database as never, "missing-revision"),
    ).rejects.toThrow("Missing listing revision");
  });

  it("handles punctuation-only queries and a defensive missing total row", async () => {
    const { database, execute } = databaseWithResults([
      [{ revision: "999991" }],
      [],
      [],
      [],
      // Self-excluding counts for the selected company facet.
      [],
    ]);
    await expect(
      searchListings(database as never, {
        query: "---",
        company: "fixture-company",
        limit: 20,
      }),
    ).resolves.toMatchObject({
      items: [],
      facets: [],
      facetCounts: [],
      total: 0,
      nextCursor: null,
      page: null,
      pageCount: 1,
    });
    expect(execute).toHaveBeenCalledTimes(5);
  });
});

describe("directory sort contracts", () => {
  it("accepts only the six server sort modes (prompt 61 P3.6)", () => {
    for (const sort of [
      "relevance",
      "newest",
      "checked",
      "difficulty_asc",
      "difficulty_desc",
      "free_first",
    ])
      expect(listingSearch.parse({ sort }).sort).toBe(sort);
    expect(listingSearch.safeParse({ sort: "popular" }).success).toBe(false);
  });

  it.each(["newest", "checked"] as const)(
    "orders %s with a stable timestamp and id tie breaker",
    async (sort) => {
      const { database, execute } = databaseWithResults([
        [{ revision: sort === "newest" ? "999992" : "999993" }],
        [],
        [],
        [{ count: 0 }],
      ]);
      await searchListings(database as never, { query: "", limit: 20, sort });
      const query = new PgDialect().sqlToQuery(execute.mock.calls[1]?.[0]).sql;
      expect(query).toContain("order by l.sort_at desc, l.id desc");
      expect(query).toContain(
        sort === "newest" ? "l.created_at as sort_at" : "max(e.created_at)",
      );
    },
  );
});

it("retains microsecond cursor precision and rejects using a different sort", async () => {
  const payload = {
    id: "11111111-1111-4111-8111-111111111111",
    createdAt: "2026-10-03T10:00:00.123456Z",
    featured: false,
    upvotes: 0,
  };
  const row = { payload, score: 0, sortAt: payload.createdAt };
  const { database } = databaseWithResults([
    [{ revision: "999994" }],
    [row, row],
    [],
    [{ count: 2 }],
  ]);
  const result = await searchListings(database as never, {
    query: "",
    limit: 1,
    sort: "checked",
  });
  expect(result.nextCursor).toBeTruthy();
  const cursor = JSON.parse(
    Buffer.from(result.nextCursor as string, "base64url").toString(),
  );
  expect(cursor.sortAt).toBe("2026-10-03T10:00:00.123456Z");
  const next = databaseWithResults([
    [{ revision: "999994" }],
    [],
    [],
    [{ count: 2 }],
  ]);
  await searchListings(next.database as never, {
    query: "",
    limit: 1,
    sort: "checked",
    cursor: result.nextCursor as string,
  });
  const query = new PgDialect().sqlToQuery(next.execute.mock.calls[1]?.[0]);
  expect(query.sql).toContain("where (l.sort_at, l.id) <");
  expect(query.params).toContain(cursor.sortAt);
  const changed = databaseWithResults([[{ revision: "999994" }]]);
  await expect(
    searchListings(changed.database as never, {
      query: "",
      limit: 1,
      sort: "newest",
      cursor: result.nextCursor as string,
    }),
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  expect(changed.execute).toHaveBeenCalledTimes(1);
});

it("treats explicit and omitted relevance as the same cursor filter", async () => {
  const payload = {
    id: "22222222-2222-4222-8222-222222222222",
    createdAt: "2026-10-03T10:00:00.000Z",
    featured: false,
    upvotes: 0,
  };
  const row = { payload, score: 0, sortAt: payload.createdAt };
  const first = databaseWithResults([
    [{ revision: "999996" }],
    [row, row],
    [],
    [{ count: 2 }],
  ]);
  const page = await searchListings(first.database as never, {
    query: "",
    limit: 1,
    sort: "relevance",
  });
  const second = databaseWithResults([
    [{ revision: "999996" }],
    [],
    [],
    [{ count: 2 }],
  ]);
  await expect(
    searchListings(second.database as never, {
      query: "",
      limit: 1,
      cursor: page.nextCursor ?? undefined,
    }),
  ).resolves.toMatchObject({ items: [], nextCursor: null });
});

describe("difficulty sort order (prompt 70 P2-6)", () => {
  it("ranks every known level and leaves unknown for last both ways", async () => {
    const { DIFFICULTY_SORT_ORDER } = await import("./listing-search");
    for (const order of Object.values(DIFFICULTY_SORT_ORDER)) {
      expect([...order].sort()).toEqual(["easy", "hard", "medium"]);
      expect(order).not.toContain("unknown");
    }
    expect(DIFFICULTY_SORT_ORDER.difficulty_desc).toEqual(
      [...DIFFICULTY_SORT_ORDER.difficulty_asc].reverse(),
    );
  });
});
