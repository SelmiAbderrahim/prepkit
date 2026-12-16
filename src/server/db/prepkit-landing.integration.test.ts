// @vitest-environment node
import { execFileSync } from "node:child_process";

import { eq } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { listings } from "@/server/db/schema";
import { applyTestSchema } from "@/test/db-schema";

vi.mock("next/cache", () => ({ unstable_cache: (reader: unknown) => reader }));
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  cache: (reader: unknown) => reader,
}));

const databaseUrl = process.env.TEST_DATABASE_URL;
const ids = {
  recent: "47000000-0000-4000-8000-000000000001",
  stale: "47000000-0000-4000-8000-000000000002",
  pending: "47000000-0000-4000-8000-000000000003",
  listing: "47000000-0000-4000-8000-000000000004",
};

let sql: ReturnType<typeof postgres>;
let readers: typeof import("@/server/prepkit/landing");

beforeAll(async () => {
  if (!databaseUrl) {
    throw new Error(
      "TEST_DATABASE_URL is required for PrepKit landing integration tests",
    );
  }
  process.env.DATABASE_URL = databaseUrl;
  sql = postgres(databaseUrl, { max: 4, prepare: false });
  await applyTestSchema(sql);
  execFileSync(process.execPath, ["scripts/seed-prepkit-registries.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
  await sql`
    insert into prepkit_companies
      (id, slug, name, allows_ai, ai_policy_notes, policy_source_url,
       source_published_at, verified_at, verification_status, policy_stale_days, status)
    values
      (${ids.recent}, 'p47-recent', 'Recent evidence', 'yes', 'Synthetic reviewed evidence.',
       'https://example.invalid/p47/recent', '2090-09-20', '2090-09-28', 'verified', 90, 'approved'),
      (${ids.stale}, 'p47-stale', 'Stale evidence', 'no', 'Synthetic old evidence.',
       'https://example.invalid/p47/stale', '2025-01-01', '2025-01-02', 'verified', 30, 'approved'),
      (${ids.pending}, 'p47-pending', 'Pending evidence', 'yes', 'Synthetic pending evidence.',
       'https://example.invalid/p47/pending', '2026-09-20', '2026-09-29', 'verified', 90, 'pending')
  `;
  readers = await import("@/server/prepkit/landing");
  const { db } = await import("@/server/db/client");
  await db.insert(listings).values({
    id: ids.listing,
    slug: "p47-database-resource",
    title: "P47 database resource",
    description: "Original deterministic test description.",
    url: "https://example.invalid/p47/resource",
    type: "resource",
    difficulty: "medium",
    priceModel: "free",
    contentMode: "original",
    sourceRepo: "tech-interview-handbook",
    sourceCommit: null,
    license: "mit",
    lastSynced: null,
    attribution: {
      sourceUrl: "https://example.invalid/p47/source",
      party: "Synthetic fixture publisher",
      notice: "Synthetic test notice.",
      licenseSnapshotHash: null,
      acquisitionMethod: "manual",
      contentHash: null,
      modificationNote: "Created for deterministic testing.",
      section: "directory",
    },
    status: "pending",
  });
  await db
    .update(listings)
    .set({ status: "approved" })
    .where(eq(listings.id, ids.listing));
}, 60_000);

afterAll(async () => {
  await sql?.end({ timeout: 5 });
});

describe.sequential("landing PostgreSQL readers", () => {
  it("orders approved policy evidence, maps stale evidence to unknown, and honors the limit", async () => {
    const rows = await readers.landingCompanyPolicies(2);
    expect(rows.map((row) => row.slug)).toEqual(["p47-recent", "p47-stale"]);
    expect(rows[0]).toMatchObject({
      status: "yes",
      verification: "verified",
      sourceUrl: "https://example.invalid/p47/recent",
      stale: false,
    });
    expect(rows[1]).toMatchObject({ status: "unknown", stale: true });
    expect(rows.some((row) => row.slug === "p47-pending")).toBe(false);
    await expect(readers.landingCompanyPolicies(1)).resolves.toHaveLength(1);
  });

  it("counts only policy states that remain reviewed on the public index", async () => {
    const stats = await readers.landingStats();

    expect(stats.checkedPolicies).toBe(1);
  });

  it("curates the home 'Free resources' picks but counts the whole directory (prompt 62 P1-25)", async () => {
    const { db } = await import("@/server/db/client");
    const extra = [
      {
        id: "47000000-0000-4000-8000-000000000005",
        slug: "p62-playbook-page",
        sourceRepo: "engineering-playbook",
        license: "cc-by-4.0",
        priceModel: "free",
      },
      {
        id: "47000000-0000-4000-8000-000000000006",
        slug: "p62-paid-course",
        sourceRepo: "tech-interview-handbook",
        license: "mit",
        priceModel: "paid",
      },
    ] as const;
    for (const row of extra) {
      await db.insert(listings).values({
        id: row.id,
        slug: row.slug,
        title: row.slug,
        description: "Original deterministic test description.",
        url: `https://example.invalid/${row.slug}`,
        type: "resource",
        difficulty: "unknown",
        priceModel: row.priceModel,
        priceMinor: row.priceModel === "paid" ? 1000 : null,
        currency: row.priceModel === "paid" ? "USD" : null,
        contentMode: "original",
        sourceRepo: row.sourceRepo,
        sourceCommit: null,
        license: row.license,
        lastSynced: null,
        attribution: {
          sourceUrl: `https://example.invalid/source/${row.slug}`,
          party: "Synthetic fixture publisher",
          notice: "Synthetic test notice.",
          licenseSnapshotHash: null,
          acquisitionMethod: "manual",
          contentHash: null,
          modificationNote: "Created for deterministic testing.",
          section: "directory",
        },
        status: "pending",
      });
      await db
        .update(listings)
        .set({ status: "approved" })
        .where(eq(listings.id, row.id));
    }
    const snapshot = await readers.landingDirectorySnapshot(6);
    expect(snapshot.items.map((item) => item.slug)).toEqual([
      "p47-database-resource",
    ]);
    expect(snapshot.total).toBe(3);
    expect(
      snapshot.facets.find(
        (row) => row.facet === "price" && row.value === "paid",
      )?.count,
    ).toBe(1);
  });

  it("returns approved listing data and immutable licensing provenance from the directory query", async () => {
    const rows = await readers.landingListings(4);
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: ids.listing,
          slug: "p47-database-resource",
          title: "P47 database resource",
          license: "mit",
          sourceRepo: "tech-interview-handbook",
          sourceCommit: null,
        }),
      ]),
    );
  });
});
