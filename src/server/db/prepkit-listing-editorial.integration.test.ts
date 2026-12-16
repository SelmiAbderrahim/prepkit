// @vitest-environment node
import { execFileSync } from "node:child_process";

import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  EDITORIAL_LOCALES,
  type ListingEditorial,
  listingEditorial,
} from "@/lib/prepkit/listing-editorial";
import { listingData } from "@/lib/prepkit/listings";
import * as schema from "@/server/db/schema";
import {
  editorialHash,
  writeListingEditorial,
} from "@/server/prepkit/listing-editorial";
import { listingBySlug, searchListings } from "@/server/prepkit/listing-search";
import { ListingError, writeListing } from "@/server/prepkit/listings";
import { applyTestSchema } from "@/test/db-schema";

// Prompt 60: the audited editorial writer, its rights gates, and the public
// binding to the exact reviewed source record.
vi.mock("server-only", () => ({}));

const databaseUrl = process.env.TEST_DATABASE_URL;
const ADMIN_ID = "16000000-0000-4000-8000-000000000001";
const MEMBER_ID = "16000000-0000-4000-8000-000000000002";
const reviewedHash = "d".repeat(64);
const commit = "e".repeat(40);

let sql: ReturnType<typeof postgres>;
let database: ReturnType<typeof drizzle<typeof schema>>;

function editorial(hash = reviewedHash): ListingEditorial {
  return listingEditorial.parse({
    version: 1,
    reviewedAt: "2026-10-02T09:00:00.000Z",
    sourceContentHash: hash,
    levels: ["early-career"],
    format: "guide",
    locales: Object.fromEntries(
      EDITORIAL_LOCALES.map((locale) => [
        locale,
        {
          summary: `(${locale}) Shows how a team writes down its collaboration norms, with a quokkaexample worked agreement.`,
          coverage: ["Working agreement sections", "Code review norms"],
          practice: "Write one story about a team norm you helped set.",
          limitations: "Team guidance, not an interview guide.",
          access: "Free English web page.",
          prerequisites:
            locale === "en"
              ? ["Know one team decision well enough to explain its tradeoffs."]
              : null,
        },
      ]),
    ),
    evidence: [
      {
        claim: "summary",
        path: "docs/agile-development/team-agreements/working-agreement.md",
        sha256: "f".repeat(64),
        locator: "opening paragraph",
      },
    ],
    brevityReason:
      "The source is narrow enough for a concise reviewed explanation.",
  });
}

async function createListing(
  slug: string,
  overrides: Record<string, unknown>,
  attribution: Record<string, unknown> = {},
) {
  const data = listingData.parse({
    slug,
    title: `Editorial fixture ${slug}`,
    description: "A synthetic derived summary of a team playbook page.",
    url: `https://example.org/${slug}`,
    type: "resource",
    difficulty: "medium",
    priceModel: "free",
    priceMinor: null,
    currency: null,
    featured: false,
    sponsored: false,
    disclosure: null,
    sourceRepo: "engineering-playbook",
    sourceCommit: commit,
    license: "cc-by-4.0",
    lastSynced: "2026-10-02T08:00:00.000Z",
    contentMode: "derived",
    attribution: {
      sourceUrl: `https://github.com/microsoft/code-with-engineering-playbook/blob/${commit}/docs/x.md`,
      party: "Microsoft and playbook contributors",
      notice: "CC BY 4.0 notice",
      licenseSnapshotHash: "c".repeat(64),
      acquisitionMethod: "github-api",
      contentHash: reviewedHash,
      modificationNote: "Shortened.",
      section: "directory",
      ...attribution,
    },
    categories: ["behavioral"],
    tags: [],
    roles: [],
    languages: [],
    ...overrides,
  });
  const created = await writeListing(database, {
    action: "create",
    actorId: ADMIN_ID,
    idempotencyKey: `create-${slug}`,
    reason: "Synthetic editorial fixture",
    data,
  });
  const approved = await writeListing(database, {
    action: "update",
    actorId: ADMIN_ID,
    idempotencyKey: `approve-${slug}`,
    reason: "Synthetic editorial fixture",
    id: created.id,
    version: created.version,
    status: "approved",
    data,
  });
  return approved;
}

async function code(promise: Promise<unknown>) {
  try {
    await promise;
    return "ok";
  } catch (error) {
    return error instanceof ListingError ? error.code : String(error);
  }
}

beforeAll(async () => {
  if (!databaseUrl)
    throw new Error("TEST_DATABASE_URL is required for editorial tests");
  sql = postgres(databaseUrl, { max: 2, prepare: false, onnotice: () => {} });
  await applyTestSchema(sql);
  execFileSync(process.execPath, ["scripts/seed-prepkit-registries.mjs"], {
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
  database = drizzle(sql, { schema });
  await database.insert(schema.users).values([
    {
      id: ADMIN_ID,
      name: "Editorial admin",
      email: "editorial-admin@example.invalid",
      emailVerified: true,
    },
    {
      id: MEMBER_ID,
      name: "Editorial member",
      email: "editorial-member@example.invalid",
      emailVerified: true,
    },
  ]);
  // MEMBER_ID has no staff role row: an ordinary member.
  await database
    .insert(schema.memberRoles)
    .values({ userId: ADMIN_ID, role: "admin" });
}, 30000);

afterAll(async () => {
  await sql?.end();
});

describe.sequential("listing editorial service", () => {
  it("writes audited, versioned, searchable editorial bound to the reviewed hash", async () => {
    const listing = await createListing("editorial-target", {});
    const input = {
      actorId: ADMIN_ID,
      listingId: listing.id,
      version: listing.version,
      idempotencyKey: "editorial-target-1",
      reason: "Reviewed PrepKit editorial",
      editorial: editorial(),
    };
    expect(await code(writeListingEditorial(database, input))).toBe("ok");
    const [row] = await database
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, listing.id));
    expect(row?.status).toBe("approved");
    expect(row?.version).toBe(listing.version + 1);
    expect(row?.editorialSearch).toContain("quokkaexample");
    expect(row?.editorialSearch).toContain("Know one team decision");
    expect(editorialHash(listingEditorial.parse(row?.editorial))).toBe(
      editorialHash(editorial()),
    );
    const audit = await database
      .select()
      .from(schema.listingAuditEvents)
      .where(
        and(
          eq(schema.listingAuditEvents.listingId, listing.id),
          eq(schema.listingAuditEvents.version, listing.version + 1),
        ),
      );
    expect(audit).toMatchObject([
      { fromStatus: "approved", toStatus: "approved" },
    ]);

    // Replay is idempotent; reusing the key for different content conflicts.
    expect(await writeListingEditorial(database, input)).toMatchObject({
      replay: true,
    });
    expect(
      await code(
        writeListingEditorial(database, {
          ...input,
          reason: "A different request under the same key",
        }),
      ),
    ).toBe("CONFLICT");
    // A stale version cannot overwrite newer editorial.
    expect(
      await code(
        writeListingEditorial(database, {
          ...input,
          idempotencyKey: "editorial-target-stale",
        }),
      ),
    ).toBe("CONFLICT");

    const detail = await listingBySlug(database, "editorial-target");
    expect(detail.editorial).toMatchObject({ sourceContentHash: reviewedHash });
    const publicEditorial = listingEditorial.parse(detail.editorial);
    expect(publicEditorial.locales.en.prerequisites).toEqual([
      "Know one team decision well enough to explain its tradeoffs.",
    ]);
    expect(publicEditorial.locales.ar.prerequisites).toBeNull();
    expect(detail.editorialSummaries?.ar).toContain("(ar)");
    const search = await searchListings(database, {
      query: "quokkaexample",
      limit: 10,
    });
    expect(search.items.map((item) => item.slug)).toContain("editorial-target");
  });

  it("hides but preserves editorial when the source record changes", async () => {
    const [row] = await database
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.slug, "editorial-target"));
    // An ingestion update rewrites attribution, never the editorial column.
    await database
      .update(schema.listings)
      .set({
        attribution: { ...row!.attribution, contentHash: "9".repeat(64) },
      })
      .where(eq(schema.listings.id, row!.id));
    const detail = await listingBySlug(database, "editorial-target");
    expect(detail.editorial).toBeNull();
    expect(detail.editorialSummaries).toBeNull();
    const [kept] = await database
      .select({ editorial: schema.listings.editorial })
      .from(schema.listings)
      .where(eq(schema.listings.id, row!.id));
    expect(kept?.editorial).not.toBeNull();
  });

  it("refuses members, mismatched hashes, link-only and blocked sources", async () => {
    const listing = await createListing("editorial-gates", {});
    const base = {
      listingId: listing.id,
      version: listing.version,
      reason: "Reviewed PrepKit editorial",
      editorial: editorial(),
    };
    expect(
      await code(
        writeListingEditorial(database, {
          ...base,
          actorId: MEMBER_ID,
          idempotencyKey: "gates-member",
        }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await code(
        writeListingEditorial(database, {
          ...base,
          actorId: ADMIN_ID,
          idempotencyKey: "gates-hash",
          editorial: editorial("1".repeat(64)),
        }),
      ),
    ).toBe("BAD_REQUEST");

    const linkOnly = await createListing(
      "editorial-link-only",
      {
        sourceRepo: "developer-roadmap",
        license: "non-redistributable",
        contentMode: "original",
        sourceCommit: null,
        lastSynced: null,
        url: "https://roadmap.sh/backend",
        description: "Link-only title and URL.",
      },
      {
        acquisitionMethod: "manual",
        sourceUrl: "https://roadmap.sh/backend",
        licenseSnapshotHash: null,
      },
    );
    expect(
      await code(
        writeListingEditorial(database, {
          actorId: ADMIN_ID,
          listingId: linkOnly.id,
          version: linkOnly.version,
          idempotencyKey: "gates-link-only",
          reason: "Must be refused",
          editorial: editorial(),
        }),
      ),
    ).toBe("BAD_REQUEST");

    // A blocked source cannot even hold a listing row, so it can never
    // receive editorial; the database guard refuses it first.
    await expect(
      database.insert(schema.listings).values({
        slug: "editorial-blocked",
        title: "Blocked source fixture",
        description: "Row from a blocked source.",
        url: "https://example.org/blocked",
        type: "resource",
        difficulty: "medium",
        priceModel: "free",
        sourceRepo: "ai-engineering-field-guide",
        license: "non-redistributable",
        contentMode: "original",
        status: "pending",
        attribution: {
          sourceUrl: "https://example.org/blocked",
          party: "Blocked",
          notice: "",
          licenseSnapshotHash: null,
          acquisitionMethod: "manual",
          contentHash: reviewedHash,
          modificationNote: "",
          section: "directory",
        },
      }),
    ).rejects.toMatchObject({ cause: { code: "23514" } });
    // The database refuses a malformed bound hash and a non-object payload;
    // the service above refuses a missing or mismatched one.
    await expect(
      sql`update prepkit_listings set editorial='{"sourceContentHash":"bad"}'::jsonb, editorial_search='x' where slug='editorial-gates'`,
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      sql`update prepkit_listings set editorial='[]'::jsonb, editorial_search='x' where slug='editorial-gates'`,
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("removes editorial with an audited null write", async () => {
    const [row] = await database
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.slug, "editorial-target"));
    expect(
      await code(
        writeListingEditorial(database, {
          actorId: ADMIN_ID,
          listingId: row!.id,
          version: row!.version,
          idempotencyKey: "editorial-target-remove",
          reason: "Source changed; editorial withdrawn pending re-review",
          editorial: null,
        }),
      ),
    ).toBe("ok");
    const [after] = await database
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, row!.id));
    expect(after?.editorial).toBeNull();
    expect(after?.editorialSearch).toBe("");
  });
});
