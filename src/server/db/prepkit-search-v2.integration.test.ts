// @vitest-environment node
/**
 * Prompt 61 Phase 3 search contracts (P3.5-P3.9) on a real database:
 * multi-value facets (OR within, AND across), legacy scalar input, sorts with
 * deterministic tie-breaks, random-access pages bound to the listing
 * revision, self-excluding facet counts, curated synonyms with a bounded book
 * penalty, and a corpus-sized paging and timing check.
 */
import { execFileSync } from "node:child_process";

import { drizzle } from "drizzle-orm/postgres-js";
import IORedis from "ioredis";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { listingData, listingSearch } from "@/lib/prepkit/listings";
import * as schema from "@/server/db/schema";
import { searchListings } from "@/server/prepkit/listing-search";
import { writeListing } from "@/server/prepkit/listings";
import { applyTestSchema } from "@/test/db-schema";
import {
  type RedisLike,
  __resetRedisSingleton,
  __setRedisForTesting,
} from "../../lib/redis";

const databaseUrl = process.env.TEST_DATABASE_URL;
const redisUrl = process.env.TEST_REDIS_URL ?? process.env.REDIS_URL;
const ADMIN_ID = "61300000-0000-4000-8000-000000000001";

let sql: ReturnType<typeof postgres>;
let database: ReturnType<typeof drizzle<typeof schema>>;
let redis: IORedis;

function fixture(slug: string, overrides: Record<string, unknown> = {}) {
  return listingData.parse({
    slug,
    title: `Fixture ${slug}`,
    description: "A synthetic original resource with no licensed body content.",
    url: `https://example.invalid/${slug}`,
    type: "resource",
    difficulty: "medium",
    priceModel: "free",
    priceMinor: null,
    currency: null,
    featured: false,
    sponsored: false,
    disclosure: null,
    sourceRepo: "tech-interview-handbook",
    sourceCommit: null,
    license: "mit",
    lastSynced: null,
    contentMode: "original",
    attribution: {
      sourceUrl: `https://example.invalid/source/${slug}`,
      party: "Synthetic Fixture Publisher",
      notice: "Synthetic test notice.",
      licenseSnapshotHash: null,
      acquisitionMethod: "manual",
      contentHash: null,
      modificationNote: "Created for deterministic testing.",
      section: "directory",
    },
    categories: ["algorithms"],
    tags: ["strings"],
    roles: ["software-engineer"],
    languages: ["typescript"],
    ...overrides,
  });
}

async function approved(slug: string, overrides: Record<string, unknown>) {
  const data = fixture(slug, overrides);
  const created = await writeListing(database, {
    action: "create",
    actorId: ADMIN_ID,
    idempotencyKey: `create-${slug}`,
    reason: "Create synthetic fixture",
    data,
  });
  return writeListing(database, {
    action: "update",
    actorId: ADMIN_ID,
    idempotencyKey: `approve-${slug}`,
    reason: "Approve synthetic fixture",
    id: created.id,
    version: created.version,
    status: "approved",
    data,
  });
}

/** The labeled relevance set (P3.9). */
const LABELED: Array<[string, Record<string, unknown>]> = [
  ["s3-arrays", { title: "Arrays and hashing patterns", tags: ["arrays"] }],
  [
    "s3-dp-patterns",
    {
      title: "Dynamic programming patterns for interviews",
      tags: ["dynamic-programming"],
      difficulty: "hard",
    },
  ],
  [
    "s3-dp-drills",
    {
      title: "Knapsack and memoization drills",
      tags: ["dynamic-programming"],
      difficulty: "easy",
      priceModel: "paid",
      priceMinor: 900,
      currency: "USD",
    },
  ],
  [
    "s3-dp-book",
    {
      title: "Dynamic programming book: the complete guide",
      type: "book",
      tags: ["dynamic-programming"],
      difficulty: "unknown",
      priceModel: "unknown",
    },
  ],
  [
    "s3-trees",
    {
      title: "Binary tree traversal practice",
      tags: ["trees"],
      difficulty: "easy",
    },
  ],
  [
    "s3-graphs",
    {
      title: "Graph algorithms with BFS and DFS",
      tags: ["graphs"],
      priceModel: "freemium",
    },
  ],
  [
    "s3-binary-search",
    { title: "Binary search on the answer", tags: ["binary-search"] },
  ],
  ["s3-heaps", { title: "Heaps and priority queues", tags: ["heaps"] }],
  [
    "s3-python",
    {
      title: "Python interview cheatsheet",
      tags: ["strings"],
      languages: ["python"],
    },
  ],
  [
    "s3-algorithms-book",
    {
      title: "Algorithms book for coding interviews",
      type: "book",
      tags: ["arrays"],
    },
  ],
  [
    "s3-behavioral",
    {
      title: "Behavioral STAR stories",
      tags: ["behavioral"],
      categories: ["behavioral"],
    },
  ],
];

const slugs = (result: { items: Array<{ slug: string }> }) =>
  result.items.map((item) => item.slug);
const search = (input: Record<string, unknown>) =>
  searchListings(database, listingSearch.parse(input));

beforeAll(async () => {
  if (!databaseUrl || !redisUrl)
    throw new Error("TEST_DATABASE_URL and TEST_REDIS_URL are required");
  sql = postgres(databaseUrl, { max: 12, prepare: false });
  await applyTestSchema(sql);
  execFileSync(process.execPath, ["scripts/seed-prepkit-registries.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: "utf8",
  });
  database = drizzle(sql, { schema });
  redis = new IORedis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 0 });
  await redis.connect();
  await redis.flushdb();
  __setRedisForTesting(redis as unknown as RedisLike);
  await sql`insert into users (id, email, email_verified, role)
    values (${ADMIN_ID}, 'search-v2-admin@example.invalid', true, 'user')`;
  await sql`insert into prepkit_member_roles (user_id, role) values (${ADMIN_ID}, 'admin')`;
  for (const [slug, overrides] of LABELED) await approved(slug, overrides);
}, 60_000);

afterAll(async () => {
  __resetRedisSingleton();
  await redis?.flushdb();
  await redis?.quit();
  await sql?.end({ timeout: 5 });
});

describe.sequential("prompt 61 Phase 3 search contracts", () => {
  it("normalizes legacy scalars and bounded lists, and refuses oversized ones", () => {
    expect(listingSearch.parse({ type: "book" }).type).toEqual(["book"]);
    expect(
      listingSearch.parse({ topic: ["trees", "arrays", "trees"] }).topic,
    ).toEqual(["arrays", "trees"]);
    expect(
      listingSearch.safeParse({ topic: Array.from({ length: 11 }, () => "x") })
        .success,
    ).toBe(false);
    expect(listingSearch.safeParse({ type: ["not-a-type"] }).success).toBe(
      false,
    );
    expect(listingSearch.safeParse({ page: 0 }).success).toBe(false);
    expect(listingSearch.safeParse({ page: 101 }).success).toBe(false);
    expect(listingSearch.safeParse({ revision: "1; drop" }).success).toBe(
      false,
    );
  });

  it("ORs values within a facet and ANDs across facets", async () => {
    const either = await search({ type: ["book", "resource"] });
    expect(either.total).toBe(LABELED.length);
    const books = await search({ type: "book" });
    expect(slugs(books).sort()).toEqual(["s3-algorithms-book", "s3-dp-book"]);
    const bookAndDp = await search({
      type: ["book"],
      topic: ["dynamic-programming"],
    });
    expect(slugs(bookAndDp)).toEqual(["s3-dp-book"]);
    const twoTopics = await search({ topic: ["trees", "graphs"] });
    expect(slugs(twoTopics).sort()).toEqual(["s3-graphs", "s3-trees"]);
  });

  it("returns self-excluding facet counts so other choices stay discoverable", async () => {
    const result = await search({ type: ["book"] });
    const typeCounts = Object.fromEntries(
      result.facetCounts
        .filter((row) => row.facet === "type")
        .map((row) => [row.value, row.count]),
    );
    // The type facet ignores its own selection; other facets apply it.
    expect(typeCounts).toEqual({ book: 2, resource: LABELED.length - 2 });
    expect(
      result.facets.filter((row) => row.facet === "type").map((r) => r.value),
    ).toEqual(["book"]);
    const topicCounts = result.facetCounts.filter(
      (row) => row.facet === "topic",
    );
    // Prompt 64 P1-8: topic counts include category ids (one parameter);
    // both books are in the default "algorithms" category.
    expect(topicCounts.map((row) => row.value).sort()).toEqual([
      "algorithms",
      "arrays",
      "dynamic-programming",
    ]);
    expect(topicCounts.find((row) => row.value === "algorithms")?.count).toBe(
      2,
    );
  });

  it("matches a topic in tags or categories and counts each listing once (prompt 64 P1-8)", async () => {
    // "algorithms" exists only as a category on these fixtures: the
    // default category of every fixture but the behavioral one.
    const algorithms = await search({ topic: ["algorithms"] });
    expect(algorithms.total).toBe(LABELED.length - 1);
    expect(slugs(algorithms)).not.toContain("s3-behavioral");
    // "behavioral" is both a tag and a category of one listing.
    const behavioral = await search({ topic: ["behavioral"] });
    expect(slugs(behavioral)).toEqual(["s3-behavioral"]);
    const counts = (await search({})).facetCounts;
    expect(
      counts.find((row) => row.facet === "topic" && row.value === "behavioral")
        ?.count,
    ).toBe(1);
    // The category facet itself is unchanged for the categories page.
    const byCategory = await search({ category: ["behavioral"] });
    expect(slugs(byCategory)).toEqual(["s3-behavioral"]);
  });

  it("sorts by difficulty and price with unknown last and deterministic ties", async () => {
    const asc = slugs(await search({ sort: "difficulty_asc", limit: 50 }));
    const rank = { easy: 1, medium: 2, hard: 3, unknown: 4 } as const;
    const difficulty = Object.fromEntries(
      LABELED.map(([slug, o]) => [
        slug,
        rank[((o.difficulty as string) ?? "medium") as keyof typeof rank],
      ]),
    );
    const ascRanks = asc.map((slug) => difficulty[slug] ?? 0);
    expect(ascRanks).toEqual([...ascRanks].sort((a, b) => a - b));
    expect(asc.at(-1)).toBe("s3-dp-book");
    const desc = slugs(await search({ sort: "difficulty_desc", limit: 50 }));
    expect(desc[0]).toBe("s3-dp-patterns");
    expect(desc.at(-1)).toBe("s3-dp-book");
    const free = slugs(await search({ sort: "free_first", limit: 50 }));
    expect(free.indexOf("s3-graphs")).toBeGreaterThan(
      free.indexOf("s3-arrays"),
    );
    expect(free.at(-1)).toBe("s3-dp-book");
    expect(free.at(-2)).toBe("s3-dp-drills");
    // Same input, same order.
    expect(slugs(await search({ sort: "free_first", limit: 50 }))).toEqual(
      free,
    );
  });

  it("serves random-access pages bound to the revision without duplicates", async () => {
    const first = await search({ sort: "difficulty_asc", limit: 4, page: 1 });
    expect(first).toMatchObject({
      page: 1,
      pageCount: 3,
      pageSize: 4,
      total: LABELED.length,
      nextCursor: null,
    });
    const pages = [first];
    for (const page of [2, 3])
      pages.push(
        await search({
          sort: "difficulty_asc",
          limit: 4,
          page,
          revision: first.revision,
        }),
      );
    const all = pages.flatMap(slugs);
    expect(all).toHaveLength(LABELED.length);
    expect(new Set(all).size).toBe(LABELED.length);
    expect(slugs(pages[2] ?? first)).toHaveLength(3);
    const beyond = await search({ sort: "difficulty_asc", limit: 4, page: 9 });
    expect(beyond).toMatchObject({ items: [], pageCount: 3, page: 9 });
    await expect(
      search({ limit: 4, page: 1, revision: "1" }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      searchListings(database, {
        query: "",
        limit: 4,
        page: 2,
        cursor: "abc",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("pages ranked sorts with an offset cursor and keeps keyset cursors for the original sorts", async () => {
    const first = await search({ sort: "free_first", limit: 5 });
    expect(first.nextCursor).toBeTruthy();
    const decoded = JSON.parse(
      Buffer.from(first.nextCursor as string, "base64url").toString(),
    );
    expect(decoded).toMatchObject({ v: 2, offset: 5 });
    const second = await search({
      sort: "free_first",
      limit: 5,
      cursor: first.nextCursor,
    });
    expect(new Set([...slugs(first), ...slugs(second)]).size).toBe(10);
    // A cursor from one sort is not accepted by another.
    await expect(
      search({ sort: "relevance", limit: 5, cursor: first.nextCursor }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const relevance = await search({ limit: 5 });
    const keyset = JSON.parse(
      Buffer.from(relevance.nextCursor as string, "base64url").toString(),
    );
    expect(keyset.v).toBe(1);
    await expect(
      search({ sort: "free_first", limit: 5, cursor: relevance.nextCursor }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it.each([
    ["dp", ["s3-dp-patterns", "s3-dp-drills"]],
    ["programación dinámica", ["s3-dp-patterns", "s3-dp-drills"]],
    ["trees", ["s3-trees"]],
    ["graphs", ["s3-graphs"]],
    ["bfs", ["s3-graphs"]],
    ["binary search", ["s3-binary-search"]],
    ["heaps", ["s3-heaps"]],
    ["priority queue", ["s3-heaps"]],
    ["python", ["s3-python"]],
    ["arrays", ["s3-arrays"]],
  ])("ranks the labeled skill results first for %j", async (query, top) => {
    const result = await search({ query, limit: 20 });
    expect(slugs(result).slice(0, top.length).sort()).toEqual([...top].sort());
    expect(slugs(result)).not.toContain("s3-behavioral");
  });

  it("keeps books after practice material for skill queries, but not for book intent", async () => {
    const dp = slugs(await search({ query: "dp", limit: 20 }));
    expect(dp).toContain("s3-dp-book");
    expect(dp.indexOf("s3-dp-book")).toBeGreaterThan(
      dp.indexOf("s3-dp-drills"),
    );
    expect(
      slugs(await search({ query: "dynamic programming book", limit: 20 }))[0],
    ).toBe("s3-dp-book");
    expect(
      slugs(await search({ query: "algorithms book", limit: 20 }))[0],
    ).toBe("s3-algorithms-book");
  });

  it("expands ds&a instead of splitting it into unrelated prefixes", async () => {
    const result = await search({ query: "ds&a", limit: 50 });
    expect(result.synonyms).toEqual(["data-structures-algorithms"]);
    expect(slugs(result)).toEqual(
      expect.arrayContaining(["s3-trees", "s3-graphs", "s3-heaps"]),
    );
    expect(slugs(result)).not.toContain("s3-behavioral");
  });

  it("tolerates a cautious typo through title trigram similarity", async () => {
    expect(
      slugs(await search({ query: "dynamc programming patterns" })),
    ).toContain("s3-dp-patterns");
  });

  it("pages a corpus-sized catalog with stable totals and bounded time", async () => {
    // 2,400 extra approved rows, inserted directly (search reads only).
    await sql`
      insert into prepkit_listings
        (slug, title, description, url, type, difficulty, price_model,
         status, source_repo, license, content_mode, attribution)
      select 'bulk-' || g, 'Bulk practice set ' || g || case when g % 3 = 0 then ' dynamic programming' else '' end,
        'Synthetic bulk description ' || g, 'https://example.invalid/bulk/' || g,
        case when g % 7 = 0 then 'book' else 'resource' end,
        (array['easy','medium','hard','unknown'])[1 + g % 4],
        (array['free','freemium','paid','unknown'])[1 + g % 4],
        'pending', 'tech-interview-handbook', 'mit', 'original',
        ${JSON.stringify(fixture("bulk").attribution)}::jsonb
      from generate_series(1, 2400) g`;
    await sql`update prepkit_listings set status = 'approved' where slug like 'bulk-%'`;
    await sql`insert into prepkit_listing_tags (listing_id, topic_id)
      select id, 'dynamic-programming' from prepkit_listings where slug like 'bulk-%' and (substring(slug from 6)::int % 2) = 0`;
    const started = Date.now();
    const first = await search({
      query: "dp",
      type: ["resource", "book"],
      sort: "difficulty_asc",
      limit: 100,
      page: 1,
    });
    const elapsed = Date.now() - started;
    expect(elapsed).toBeLessThan(5_000);
    const seen = new Set(slugs(first));
    for (let page = 2; page <= first.pageCount; page++) {
      const next = await search({
        query: "dp",
        type: ["resource", "book"],
        sort: "difficulty_asc",
        limit: 100,
        page,
        revision: first.revision,
      });
      expect(next.total).toBe(first.total);
      for (const slug of slugs(next)) {
        expect(seen.has(slug)).toBe(false);
        seen.add(slug);
      }
    }
    expect(seen.size).toBe(first.total);
    // The match uses the GIN full-text index or the topic join, never a
    // per-row nested scan of the whole join tables.
    const plan = await sql.unsafe(
      `explain (format json) select count(*) from prepkit_listings l
        where l.status='approved' and (l.search_vector @@ to_tsquery('simple', 'dynamic:* & programming:*')
          or exists(select 1 from prepkit_listing_tags t where t.listing_id=l.id and t.topic_id in ('dynamic-programming')))`,
    );
    const total = (
      plan[0] as unknown as {
        "QUERY PLAN": [{ Plan: { "Total Cost": number } }];
      }
    )["QUERY PLAN"][0].Plan["Total Cost"];
    expect(total).toBeLessThan(50_000);
  }, 180_000);
});
