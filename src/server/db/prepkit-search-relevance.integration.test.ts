// @vitest-environment node
/**
 * Prompt 62 V.5 / P1-25: relevance of the queries the search page suggests
 * and the ones QA reported, plus the curated home and related picks. The
 * fixtures copy the shape of the live failures: the right record names the
 * subject in its title or as an exact phrase, while a wrong record only
 * scatters the same words (or a prefix such as "sums") through its text.
 */
import { execFileSync } from "node:child_process";

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { listingData, listingSearch } from "@/lib/prepkit/listings";
import * as schema from "@/server/db/schema";
import {
  EDITORIAL_PICK_EXCLUDED_SOURCES,
  searchListings,
} from "@/server/prepkit/listing-search";
import { writeListing } from "@/server/prepkit/listings";
import { applyTestSchema } from "@/test/db-schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const ADMIN_ID = "62250000-0000-4000-8000-000000000001";

let sql: ReturnType<typeof postgres>;
let database: ReturnType<typeof drizzle<typeof schema>>;

const SOURCES = {
  "tech-interview-handbook": "mit",
  "engineering-playbook": "cc-by-4.0",
  "open-source-guides": "cc-by-4.0",
} as const;

function fixture(slug: string, overrides: Record<string, unknown>) {
  const sourceRepo =
    (overrides.sourceRepo as keyof typeof SOURCES | undefined) ??
    "tech-interview-handbook";
  return listingData.parse({
    slug,
    title: `Fixture ${slug}`,
    description: "A synthetic original resource with no licensed body content.",
    url: `https://example.invalid/${slug}`,
    type: "resource",
    difficulty: "unknown",
    priceModel: "free",
    priceMinor: null,
    currency: null,
    featured: false,
    sponsored: false,
    disclosure: null,
    sourceRepo,
    sourceCommit: null,
    license: SOURCES[sourceRepo],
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
    tags: [],
    roles: [],
    languages: [],
    ...overrides,
  });
}

const CORPUS: Array<[string, Record<string, unknown>]> = [
  // "rate limit": the subject in the title beats scattered words.
  [
    "rl-guide",
    {
      title: "Rate limiting for API design interviews",
      description: "Token bucket and sliding window limiters.",
      categories: ["system-design"],
      tags: ["system-design"],
    },
  ],
  [
    "rl-scattered",
    {
      title: "Reliability",
      description:
        "Error rates matter. Each service has a limit on retries before it fails.",
      categories: ["system-design"],
    },
  ],
  // "two sum": the exact phrase beats "two sums" in a definition.
  [
    "ts-hash",
    {
      title: "Hash table cheatsheet",
      description:
        "Uses the Two Sum problem to compare the nested loop with a hash map.",
      tags: ["arrays"],
    },
  ],
  [
    "ts-partition",
    {
      title: "Integer partition",
      description:
        "A partition writes n as a sum. Two sums that differ only in order are the same partition, and the sum of two parts is counted once.",
    },
  ],
  // "system design": a tagged guide beats a book and a passing mention.
  [
    "sd-guide",
    {
      title: "System design interview guide",
      description: "How the round runs and what interviewers look for.",
      categories: ["system-design"],
      tags: ["system-design"],
    },
  ],
  [
    "sd-book",
    {
      title: "Designing systems: a system design book",
      type: "book",
      categories: ["system-design"],
      tags: ["system-design"],
    },
  ],
  [
    "sd-mention",
    {
      title: "Career growth for engineers",
      description:
        "Covers design reviews, and a short note on system ownership.",
    },
  ],
  // The suggested replacement for "Grind 75": "dynamic programming".
  [
    "dp-cheatsheet",
    {
      title: "Dynamic programming cheatsheet for coding interviews",
      tags: ["dynamic-programming"],
    },
  ],
  [
    "dp-problem",
    {
      title: "Combination sum problem",
      description:
        "Solved with backtracking; a dynamic programming variant counts the ways.",
    },
  ],
  // Curated surfaces: off-topic sources and paid listings are not picks.
  [
    "pick-playbook",
    {
      title: "Agile ceremonies",
      sourceRepo: "engineering-playbook",
      categories: ["system-design"],
      tags: ["system-design"],
    },
  ],
  [
    "pick-osg",
    {
      title: "Starting an open source project",
      sourceRepo: "open-source-guides",
      categories: ["system-design"],
      tags: ["system-design"],
    },
  ],
  [
    "pick-paid",
    {
      title: "Paid mock interview course",
      type: "course",
      priceModel: "paid",
      priceMinor: 4900,
      currency: "USD",
      categories: ["system-design"],
      tags: ["system-design"],
    },
  ],
];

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

const top = async (query: string) =>
  (await searchListings(database, listingSearch.parse({ query, limit: 5 })))
    .items[0]?.slug;

beforeAll(async () => {
  if (!databaseUrl) throw new Error("TEST_DATABASE_URL is required");
  sql = postgres(databaseUrl, { max: 6, prepare: false });
  await applyTestSchema(sql);
  execFileSync(process.execPath, ["scripts/seed-prepkit-registries.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: "utf8",
  });
  database = drizzle(sql, { schema });
  await sql`insert into users (id, email, email_verified, role)
    values (${ADMIN_ID}, 'search-relevance@example.invalid', true, 'user')`;
  await sql`insert into prepkit_member_roles (user_id, role) values (${ADMIN_ID}, 'admin')`;
  for (const [slug, overrides] of CORPUS) await approved(slug, overrides);
}, 60_000);

afterAll(async () => {
  await sql?.end({ timeout: 5 });
});

describe.sequential("prompt 62 search relevance (V.5)", () => {
  it.each([
    ["rate limit", "rl-guide"],
    ["rate limiter", "rl-guide"],
    ["rate-limiting", "rl-guide"],
    ["two sum", "ts-hash"],
    ["two-sum", "ts-hash"],
    ["system design", "sd-guide"],
    ["system-design", "sd-guide"],
    ["dynamic programming", "dp-cheatsheet"],
  ])("puts a relevant record first for %j", async (query, slug) => {
    expect(await top(query)).toBe(slug);
  });

  it("keeps matching books after practice material but in the results", async () => {
    const result = await searchListings(
      database,
      listingSearch.parse({ query: "system design", limit: 20 }),
    );
    const order = result.items.map((item) => item.slug);
    expect(order).toContain("sd-book");
    expect(order.indexOf("sd-book")).toBeGreaterThan(order.indexOf("sd-guide"));
    expect(order.at(-1)).toBe("sd-book");
  });

  it("builds home picks from free, on-topic listings only", async () => {
    const picks = await searchListings(database, {
      query: "",
      limit: 50,
      picks: { freeOnly: true },
    });
    expect(picks.items.length).toBeGreaterThan(0);
    for (const item of picks.items) {
      expect(item.priceModel).toBe("free");
      expect(
        EDITORIAL_PICK_EXCLUDED_SOURCES as readonly string[],
      ).not.toContain(item.sourceRepo);
    }
    // The directory itself still lists every approved record.
    const all = await searchListings(database, { query: "", limit: 50 });
    expect(all.total).toBe(CORPUS.length);
  });

  it("ranks related picks by shared topics and leaves off-topic sources out", async () => {
    const [guide] = await sql<{ id: string }[]>`
      select id from prepkit_listings where slug = 'sd-guide'`;
    if (!guide) throw new Error("fixture missing");
    const related = await searchListings(
      database,
      { query: "", limit: 6, picks: { freeOnly: false } },
      guide.id,
    );
    const order = related.items.map((item) => item.slug);
    expect(order).not.toContain("pick-playbook");
    expect(order).not.toContain("pick-osg");
    expect(order).not.toContain("sd-guide");
    // The three records sharing the topic lead; the untagged one follows.
    expect(order.slice(0, 3).sort()).toEqual(
      ["pick-paid", "rl-guide", "sd-book"].sort(),
    );
    expect(order).toContain("rl-scattered");
    expect(order.indexOf("rl-scattered")).toBeGreaterThan(2);
  });
});
