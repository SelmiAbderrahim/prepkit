// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";

import { drizzle } from "drizzle-orm/postgres-js";
import IORedis from "ioredis";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { listingData } from "@/lib/prepkit/listings";
import { cached } from "@/lib/redis-cache";
import * as schema from "@/server/db/schema";
import { listingBySlug, searchListings } from "@/server/prepkit/listing-search";
import { ListingError, writeListing } from "@/server/prepkit/listings";
import { applyTestSchema } from "@/test/db-schema";
import {
  type RedisLike,
  __resetRedisSingleton,
  __setRedisForTesting,
} from "../../lib/redis";

const databaseUrl = process.env.TEST_DATABASE_URL;
const redisUrl = process.env.TEST_REDIS_URL ?? process.env.REDIS_URL;
const ADMIN_ID = "14000000-0000-4000-8000-000000000001";
const MEMBER_ID = "14000000-0000-4000-8000-000000000002";
const sha = "a".repeat(64);
const commit = "b".repeat(40);

let sql: ReturnType<typeof postgres>;
let database: ReturnType<typeof drizzle<typeof schema>>;
let redis: IORedis;

function seedRegistries() {
  execFileSync(process.execPath, ["scripts/seed-prepkit-registries.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: "utf8",
  });
}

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

async function createApproved(
  slug: string,
  overrides: Record<string, unknown> = {},
) {
  const data = fixture(slug, overrides);
  const created = await writeListing(database, {
    action: "create",
    actorId: ADMIN_ID,
    idempotencyKey: `create-${slug}`,
    reason: "Create synthetic fixture",
    data,
  });
  const approved = await writeListing(database, {
    action: "update",
    actorId: ADMIN_ID,
    idempotencyKey: `approve-${slug}`,
    reason: "Approve synthetic fixture",
    id: created.id,
    version: created.version,
    status: "approved",
    data,
  });
  return { ...approved, data };
}

beforeAll(async () => {
  if (!databaseUrl)
    throw new Error(
      "TEST_DATABASE_URL is required for PrepKit listing integration tests",
    );
  if (!redisUrl)
    throw new Error(
      "TEST_REDIS_URL or REDIS_URL is required for PrepKit listing integration tests",
    );
  sql = postgres(databaseUrl, { max: 12, prepare: false });
  await applyTestSchema(sql);
  seedRegistries();
  database = drizzle(sql, { schema });
  redis = new IORedis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 0 });
  await redis.connect();
  await redis.flushdb();
  __setRedisForTesting(redis as unknown as RedisLike);
  await sql`
    insert into users (id, email, email_verified, role)
    values
      (${ADMIN_ID}, 'listing-admin@example.invalid', true, 'user'),
      (${MEMBER_ID}, 'listing-member@example.invalid', true, 'user')
  `;
  await sql`insert into prepkit_member_roles (user_id, role) values (${ADMIN_ID}, 'admin')`;
}, 30_000);

afterAll(async () => {
  __resetRedisSingleton();
  await redis?.flushdb();
  await redis?.quit();
  await sql?.end({ timeout: 5 });
});

describe.sequential("PrepKit listing database and search contract", () => {
  it("replays pg_trgm, weighted full-text schema, indexes, and generated projection", async () => {
    const migrations = readdirSync(path.resolve(process.cwd(), "drizzle"))
      .filter((file) => file.endsWith(".sql"))
      .sort();
    expect(migrations).toContain("0010_prepkit_listings_search.sql");
    const extension = await sql`
      select extname, n.nspname as schema
      from pg_extension e join pg_namespace n on n.oid=e.extnamespace
      where extname='pg_trgm'
    `;
    expect(extension).toEqual([{ extname: "pg_trgm", schema: "public" }]);
    const indexes = await sql<{ indexname: string }[]>`
      select indexname from pg_indexes
      where tablename='prepkit_listings' order by indexname
    `;
    expect(indexes.map((row) => row.indexname)).toEqual(
      expect.arrayContaining([
        "prepkit_listings_search_idx",
        "prepkit_listings_title_trgm_idx",
        "prepkit_listings_status_featured_idx",
      ]),
    );
    const [column] = await sql<{ expression: string }[]>`
      select generation_expression as expression
      from information_schema.columns
      where table_name='prepkit_listings' and column_name='search_vector'
    `;
    expect(column?.expression).toContain("setweight");
    expect(column?.expression).toContain("'A'::\"char\"");
    expect(column?.expression).toContain("'B'::\"char\"");
    expect(column?.expression).toContain("'C'::\"char\"");
  });

  it("enforces rights, attribution, money, joins, and append-only moderation evidence", async () => {
    const valid = fixture("rights-valid", {
      priceModel: "paid",
      priceMinor: 12_345,
      currency: "USD",
      sponsored: true,
      disclosure: "Synthetic sponsored fixture disclosure.",
      contentMode: "derived",
      sourceCommit: commit,
      lastSynced: "2026-09-25T12:00:00.000Z",
      attribution: {
        ...fixture("attribution").attribution,
        acquisitionMethod: "git",
        contentHash: sha,
        licenseSnapshotHash: sha,
      },
    });
    const created = await writeListing(database, {
      action: "create",
      actorId: ADMIN_ID,
      idempotencyKey: "rights-valid-create",
      reason: "Rights fixture",
      data: valid,
    });
    const [stored] = await sql<
      { price_minor: number; submitted_by: string; taxonomy_text: string }[]
    >`select price_minor, submitted_by, taxonomy_text from prepkit_listings where id=${created.id}`;
    expect(stored).toEqual({
      price_minor: 12_345,
      submitted_by: ADMIN_ID,
      taxonomy_text: "algorithms strings",
    });

    const rejected = [
      fixture("blocked-source", {
        sourceRepo: "ai-engineering-field-guide",
        license: "non-redistributable",
      }),
      fixture("link-derived", {
        sourceRepo: "developer-roadmap",
        license: "non-redistributable",
        contentMode: "derived",
        sourceCommit: commit,
        lastSynced: "2026-09-25T12:00:00.000Z",
        attribution: {
          ...fixture("attribution").attribution,
          acquisitionMethod: "git",
          contentHash: sha,
          licenseSnapshotHash: sha,
        },
      }),
      fixture("link-long", {
        sourceRepo: "developer-roadmap",
        license: "non-redistributable",
        description: "x".repeat(501),
      }),
      fixture("restricted-host-nonmanual", {
        url: "https://github.com/kamranahmedse/developer-roadmap/tree/master",
        attribution: {
          ...fixture("attribution").attribution,
          acquisitionMethod: "git",
        },
      }),
      fixture("mismatched-license", { license: "cc-by-4.0" }),
      fixture("missing-source", { sourceRepo: "missing-source" }),
      fixture("missing-license", { license: "missing-license" }),
      fixture("missing-category", { categories: ["missing-category"] }),
      fixture("bad-share-alike", {
        sourceRepo: "coding-interview-university",
        license: "cc-by-sa-4.0",
        contentMode: "derived",
        sourceCommit: commit,
        lastSynced: "2026-09-25T12:00:00.000Z",
        attribution: {
          ...fixture("attribution").attribution,
          acquisitionMethod: "git",
          contentHash: sha,
          licenseSnapshotHash: sha,
        },
      }),
      fixture("neetcode-derived", {
        sourceRepo: "neetcode-150-blind-75",
        contentMode: "derived",
        sourceCommit: commit,
        lastSynced: "2026-09-25T12:00:00.000Z",
        attribution: {
          ...fixture("attribution").attribution,
          acquisitionMethod: "git",
          contentHash: sha,
          licenseSnapshotHash: sha,
        },
      }),
      fixture("derived-manual", {
        contentMode: "derived",
        sourceCommit: commit,
        lastSynced: "2026-09-25T12:00:00.000Z",
        attribution: {
          ...fixture("attribution").attribution,
          contentHash: sha,
          licenseSnapshotHash: sha,
        },
      }),
    ];
    for (const [index, data] of rejected.entries()) {
      await expect(
        writeListing(database, {
          action: "create",
          actorId: ADMIN_ID,
          idempotencyKey: `rights-rejected-${index}`,
          reason: "Reject unsafe fixture",
          data,
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    await expect(
      sql`update prepkit_listing_audit_events set reason='tampered'`,
    ).rejects.toThrow(/append-only/i);
    await expect(sql`delete from prepkit_listing_audit_events`).rejects.toThrow(
      /append-only/i,
    );
    await expect(sql`truncate prepkit_listing_audit_events`).rejects.toThrow(
      /append-only/i,
    );
  });

  it("ranks title above tag above description, supports prefix/typo, and returns combined facets", async () => {
    await createApproved("ranking-title", {
      title: "Arrays reference",
      description: "Synthetic neutral summary.",
      tags: ["strings"],
      featured: false,
      priceModel: "paid",
      priceMinor: 2500,
      currency: "USD",
    });
    await createApproved("ranking-tag", {
      title: "Synthetic patterns",
      description: "Synthetic neutral summary.",
      tags: ["arrays"],
      featured: true,
      priceModel: "paid",
      priceMinor: 2500,
      currency: "USD",
    });
    await createApproved("ranking-description", {
      title: "Synthetic workbook",
      description: "A synthetic guide mentioning arrays in its description.",
      tags: ["strings"],
      priceModel: "paid",
      priceMinor: 2500,
      currency: "USD",
    });
    await createApproved("ranking-typo", {
      title: "Algorithms workshop",
      categories: ["system-design"],
      tags: ["strings"],
      difficulty: "hard",
      type: "course",
      roles: ["backend-engineer"],
      languages: ["python"],
      priceModel: "freemium",
    });

    const ranked = await searchListings(database, {
      query: "arrays",
      limit: 20,
    });
    expect(ranked.items.slice(0, 3).map((item) => item.slug)).toEqual([
      "ranking-title",
      "ranking-tag",
      "ranking-description",
    ]);
    expect(
      (await searchListings(database, { query: "algor", limit: 20 })).items,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ slug: "ranking-typo" }),
      ]),
    );
    expect(
      (await searchListings(database, { query: "algoritms", limit: 20 })).items,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ slug: "ranking-typo" }),
      ]),
    );
    const related = await searchListings(
      database,
      { query: "", limit: 20 },
      ranked.items[0]?.id,
    );
    expect(related.items.every((item) => item.id !== ranked.items[0]?.id)).toBe(
      true,
    );
    const combined = await searchListings(database, {
      query: "arrays",
      type: "resource",
      category: "algorithms",
      topic: "arrays",
      role: "software-engineer",
      difficulty: "medium",
      price: "paid",
      language: "typescript",
      limit: 20,
    });
    expect(combined.total).toBe(1);
    expect(combined.items[0]?.slug).toBe("ranking-tag");
    expect(combined.facets).toEqual(
      expect.arrayContaining([
        { facet: "type", value: "resource", count: 1 },
        { facet: "category", value: "algorithms", count: 1 },
        { facet: "topic", value: "arrays", count: 1 },
        { facet: "role", value: "software-engineer", count: 1 },
        { facet: "difficulty", value: "medium", count: 1 },
        { facet: "price", value: "paid", count: 1 },
        { facet: "language", value: "typescript", count: 1 },
      ]),
    );
  });

  it("keeps public reads private, deterministic, cursor-bound, and stable across inserts", async () => {
    const pending = await writeListing(database, {
      action: "create",
      actorId: ADMIN_ID,
      idempotencyKey: "pending-private",
      reason: "Keep pending private",
      data: fixture("pending-private"),
    });
    const first = await searchListings(database, { query: "", limit: 2 });
    expect(first.nextCursor).toBeTruthy();
    expect(first.items.every((item) => !("submittedBy" in item))).toBe(true);
    expect(first.items.every((item) => item.attribution && item.license)).toBe(
      true,
    );
    expect(first.items.some((item) => item.id === pending.id)).toBe(false);

    const decoded = JSON.parse(
      Buffer.from(first.nextCursor!, "base64url").toString("utf8"),
    );
    expect(Buffer.from(JSON.stringify(decoded)).toString("base64url")).toBe(
      first.nextCursor,
    );
    const second = await searchListings(database, {
      query: "",
      limit: 2,
      cursor: first.nextCursor!,
    });
    expect(second.items.map((item) => item.id)).not.toEqual(
      expect.arrayContaining(first.items.map((item) => item.id)),
    );
    await expect(
      searchListings(database, {
        query: "different",
        limit: 2,
        cursor: first.nextCursor!,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      searchListings(database, { query: "", limit: 2, cursor: "not-json" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    await createApproved("insert-invalidates-cursor");
    await expect(
      searchListings(database, {
        query: "",
        limit: 2,
        cursor: first.nextCursor!,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    const allIds: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await searchListings(database, {
        query: "",
        limit: 2,
        cursor,
      });
      allIds.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(allIds.length).toBe(
      (await searchListings(database, { query: "", limit: 100 })).total,
    );
  });

  it.each(["newest", "checked"] as const)(
    "paginates %s in timestamp/id order without skipping or repeating records",
    async (sort) => {
      const baseline = await searchListings(database, {
        query: "",
        limit: 100,
        sort,
      });
      const all: typeof baseline.items = [];
      let cursor: string | undefined;
      do {
        const page = await searchListings(database, {
          query: "",
          limit: 1,
          sort,
          cursor,
        });
        all.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      expect(all.map((item) => item.id)).toEqual(
        baseline.items.map((item) => item.id),
      );
      expect(new Set(all.map((item) => item.id)).size).toBe(all.length);
      const timestamp = (item: (typeof all)[number]) =>
        new Date(
          sort === "newest" ? item.createdAt : (item.reviewedAt ?? 0),
        ).getTime();
      for (let i = 1; i < all.length; i++)
        expect(timestamp(all[i - 1]!)).toBeGreaterThanOrEqual(
          timestamp(all[i]!),
        );
      const first = await searchListings(database, {
        query: "",
        limit: 1,
        sort,
      });
      expect(first.nextCursor).toBeTruthy();
      await expect(
        searchListings(database, {
          query: "",
          limit: 1,
          sort: sort === "newest" ? "checked" : "newest",
          cursor: first.nextCursor!,
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    },
  );

  it("invalidates Redis reads after writes and guards related/detail access", async () => {
    const row = await createApproved("cache-visible");
    await redis.flushdb();
    const [beforeRevision] = await sql<{ revision: string }[]>`
      select revision::text from prepkit_listing_revision where id=1
    `;
    const oldLoader = vi.fn(async () => ({ id: row.id, status: "approved" }));
    const cacheOptions = {
      namespace: "prepkit:listings:detail:v2",
      ttlSeconds: 60,
      redis: redis as unknown as RedisLike,
    };
    await cached(
      { revision: beforeRevision?.revision, slug: row.data.slug },
      oldLoader,
      cacheOptions,
    );
    await cached(
      { revision: beforeRevision?.revision, slug: row.data.slug },
      oldLoader,
      cacheOptions,
    );
    expect(oldLoader).toHaveBeenCalledTimes(1);
    await expect(listingBySlug(database, row.data.slug)).resolves.toMatchObject(
      {
        id: row.id,
      },
    );
    await searchListings(database, { query: "cache", limit: 20 });
    const replay = await writeListing(database, {
      action: "retire",
      actorId: ADMIN_ID,
      idempotencyKey: "retire-cache-visible",
      reason: "Retire synthetic fixture",
      id: row.id,
      version: row.version,
    });
    expect(replay.status).toBe("retired");
    const [afterRevision] = await sql<{ revision: string }[]>`
      select revision::text from prepkit_listing_revision where id=1
    `;
    expect(afterRevision?.revision).not.toBe(beforeRevision?.revision);
    const newLoader = vi.fn(async () => ({ id: row.id, status: "retired" }));
    await expect(
      cached(
        { revision: afterRevision?.revision, slug: row.data.slug },
        newLoader,
        cacheOptions,
      ),
    ).resolves.toMatchObject({ status: "retired" });
    expect(newLoader).toHaveBeenCalledTimes(1);
    expect(await redis.keys("cache:prepkit:listings:detail:v2:*")).toHaveLength(
      2,
    );
    await expect(listingBySlug(database, row.data.slug)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(
      (await searchListings(database, { query: "cache", limit: 20 })).items,
    ).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: row.id })]),
    );
    await expect(
      searchListings(database, { query: "", limit: 5 }, row.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("rechecks role, supplied target, immutable submitter, versions, transitions, and idempotency", async () => {
    const row = await createApproved("admin-guards");
    const replayInput = {
      action: "retire" as const,
      actorId: ADMIN_ID,
      idempotencyKey: "admin-concurrent-replay",
      reason: "Concurrent deterministic retry",
      id: row.id,
      version: row.version,
    };
    const [a, b] = await Promise.all([
      writeListing(database, replayInput),
      writeListing(database, replayInput),
    ]);
    expect(a).toEqual(b);
    await expect(
      writeListing(database, { ...replayInput, reason: "Conflicting retry" }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      writeListing(database, {
        ...replayInput,
        idempotencyKey: "missing-target",
        id: "14000000-0000-4000-8000-000000009999",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      writeListing(database, {
        action: "create",
        actorId: MEMBER_ID,
        idempotencyKey: "member-cannot-create",
        reason: "Reject member write",
        data: fixture("member-cannot-create"),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const pending = await writeListing(database, {
      action: "create",
      actorId: ADMIN_ID,
      idempotencyKey: "transition-pending",
      reason: "Transition fixture",
      data: fixture("transition-pending"),
    });
    await expect(
      writeListing(database, {
        action: "create",
        actorId: ADMIN_ID,
        idempotencyKey: "create-without-data",
        reason: "Missing create data",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      writeListing(database, {
        action: "update",
        actorId: ADMIN_ID,
        idempotencyKey: "update-without-data",
        reason: "Missing update data",
        id: pending.id,
        version: pending.version,
        status: "approved",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      writeListing(database, {
        action: "update",
        actorId: ADMIN_ID,
        idempotencyKey: "update-without-status",
        reason: "Missing update status",
        id: pending.id,
        version: pending.version,
        data: fixture("transition-pending"),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      writeListing(database, {
        action: "update",
        actorId: ADMIN_ID,
        idempotencyKey: "immutable-slug",
        reason: "Reject slug replacement",
        id: pending.id,
        version: pending.version,
        status: "approved",
        data: fixture("replacement-slug"),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const emptyJoins = await writeListing(database, {
      action: "create",
      actorId: ADMIN_ID,
      idempotencyKey: "empty-joins",
      reason: "Exercise optional joins",
      data: fixture("empty-joins", {
        categories: [],
        tags: [],
        roles: [],
        languages: [],
      }),
    });
    expect(emptyJoins.status).toBe("pending");
    await expect(
      writeListing(database, {
        action: "update",
        actorId: ADMIN_ID,
        idempotencyKey: "transition-stale",
        reason: "Stale version",
        id: pending.id,
        version: 99,
        status: "approved",
        data: fixture("transition-pending"),
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const rejected = await writeListing(database, {
      action: "update",
      actorId: ADMIN_ID,
      idempotencyKey: "transition-reject",
      reason: "Reject synthetic fixture",
      id: pending.id,
      version: pending.version,
      status: "rejected",
      data: fixture("transition-pending"),
    });
    await expect(
      writeListing(database, {
        action: "update",
        actorId: ADMIN_ID,
        idempotencyKey: "transition-illegal",
        reason: "Illegal transition",
        id: pending.id,
        version: rejected.version,
        status: "approved",
        data: fixture("transition-pending"),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const [submitter] = await sql<{ submitted_by: string }[]>`
      select submitted_by from prepkit_listings where id=${pending.id}
    `;
    expect(submitter?.submitted_by).toBe(ADMIN_ID);
    expect(new ListingError("BAD_REQUEST").message).toBe("BAD_REQUEST");
  });
});
