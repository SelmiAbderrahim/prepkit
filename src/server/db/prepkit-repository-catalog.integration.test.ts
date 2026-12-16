/** @vitest-environment node */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
const control = vi.hoisted(() => ({
  enrich: false,
  invalid: false,
  drop: undefined as string | undefined,
}));
vi.mock("@/lib/prepkit/ingestion-parsers", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/lib/prepkit/ingestion-parsers")>();
  return {
    ...original,
    parseSource: (...args: Parameters<typeof original.parseSource>) => {
      const result = original.parseSource(...args);
      if (args[0] === "javascript-algorithms") {
        if (control.drop)
          result.records = result.records.filter((r) => r.key !== control.drop);
        if (control.enrich)
          for (const record of result.records)
            if (record.kind === "listing")
              record.description +=
                " Additional repository detail for the synthetic test.";
        const listing = result.records.find((r) => r.kind === "listing");
        if (control.invalid && listing?.kind === "listing")
          result.records.push({
            ...listing,
            key: "synthetic-new",
            title: "Synthetic new resource",
            url: "https://example.com/synthetic",
            roles: ["unregistered-role"],
          });
      }
      return result;
    },
  };
});
import {
  type EditorialFile,
  applyCatalogEditorial,
  editorialFile,
  exportCatalogEditorial,
  verifyEditorialEvidence,
} from "../../../scripts/prepkit-seed/editorial";
import {
  BACKFILL_REASON,
  type BackfillFile,
  backfillReviewHash,
} from "../../../scripts/prepkit-seed/listing-backfill";
import { LINK_QUARANTINE_REASON } from "../../../scripts/prepkit-seed/listing-backfill-apply";
import {
  type CatalogReview,
  approvedCatalogHashes,
  catalogInventory,
  importRepositoryCatalog,
  readRepositoryCatalog,
} from "../../../scripts/prepkit-seed/repository-catalog";
import { INGESTION_SOURCES } from "../../lib/prepkit/ingestion";
import { EDITORIAL_LOCALES } from "../../lib/prepkit/listing-editorial";
import { applyTestSchema } from "../../test/db-schema";
import * as schema from "../db/schema";
import { runSourceSync } from "../prepkit/ingestion";
import { createRecordedFetcher } from "../prepkit/ingestion-fetch";
import { editorialHash } from "../prepkit/listing-editorial";
const url = process.env.TEST_DATABASE_URL;
const actorId = "ab000000-0000-4000-8000-000000000001";
const recordings = "quality/ingestion-recordings";
const now = new Date("2026-10-01T12:00:00Z");
// Each import is a separate operator run; seed evidence orders by run time.
let tick = 0;
const later = () => new Date(now.getTime() + ++tick * 1000);
let connection: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle<typeof schema>>;
const review = async (approveKey?: string): Promise<CatalogReview> => ({
  version: 1,
  entries: (await readRepositoryCatalog(recordings)).entries.map((entry) => ({
    ...entry,
    review: {
      status: entry.sourceKey === approveKey ? "approved" : "pending",
      reason: "Synthetic integration fixture editorial review",
    },
    link: {
      url: entry.url,
      checkedAt: now.toISOString(),
      status: "healthy",
      httpStatus: 200,
      reviewRequired: false,
    },
  })),
});
beforeAll(async () => {
  if (!url)
    throw new Error(
      "TEST_DATABASE_URL is required for repository catalog integration tests",
    );
  connection = postgres(url, { max: 2, prepare: false, onnotice: () => {} });
  await applyTestSchema(connection);
  for (const script of [
    "scripts/seed-prepkit-registries.mjs",
    "scripts/seed-prepkit-company-policies.mjs",
  ])
    execFileSync(process.execPath, [script], {
      env: { ...process.env, DATABASE_URL: url },
      stdio: "pipe",
    });
  db = drizzle(connection, { schema });
  await db.insert(schema.users).values({
    id: actorId,
    name: "Synthetic catalog administrator",
    email: "catalog@example.invalid",
    emailVerified: true,
  });
  await db
    .insert(schema.memberRoles)
    .values({ userId: actorId, role: "admin" });
}, 30000);
afterAll(async () => {
  await connection?.end();
});

describe.sequential("repository catalog transaction and review", () => {
  let approvedKey: string;
  let listingId: string;
  let before: typeof schema.listings.$inferSelect | undefined;
  it("publishes only reviewed rows and preserves approved content when an enrichment remains pending", async () => {
    const manifest = await review();
    approvedKey = manifest.entries.find(
      (e) => e.sourceId === "javascript-algorithms",
    )!.sourceKey;
    await importRepositoryCatalog(
      db,
      actorId,
      await review(approvedKey),
      recordings,
      { now: later() },
    );
    const [derived] = await db
      .select()
      .from(schema.derivedRecords)
      .where(
        and(
          eq(schema.derivedRecords.sourceRepo, "javascript-algorithms"),
          eq(schema.derivedRecords.sourceKey, approvedKey),
        ),
      );
    listingId = derived!.entityId;
    [before] = await db
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, listingId));
    expect(before!.status).toBe("approved");
    const priorReview = await review(approvedKey);
    control.enrich = true;
    await runSourceSync(db, {
      sourceId: "javascript-algorithms",
      trigger: "cli",
      fetcher: createRecordedFetcher(recordings),
      reviewedHashes: approvedCatalogHashes(priorReview).get(
        "javascript-algorithms",
      ),
      now: () => now,
    });
    const [afterStaleReview] = await db
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, listingId));
    expect(afterStaleReview).toEqual(before);
    await importRepositoryCatalog(db, actorId, await review(), recordings, {
      now: later(),
    });
    const [after] = await db
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, listingId));
    expect(after).toEqual(before);
  }, 60000);
  it("rolls back a reviewed enrichment in dry-run, then imports and replays without changing IDs or versions", async () => {
    const manifest = await review(approvedKey);
    await importRepositoryCatalog(db, actorId, manifest, recordings, {
      now: later(),
      dryRun: true,
    });
    const [afterDryRun] = await db
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, listingId));
    expect(afterDryRun).toEqual(before);
    await importRepositoryCatalog(db, actorId, manifest, recordings, {
      now: later(),
    });
    const [after] = await db
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, listingId));
    expect(after!.description).toContain("Additional repository detail");
    const replay = await importRepositoryCatalog(
      db,
      actorId,
      manifest,
      recordings,
      { now: later() },
    );
    const [replayed] = await db
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, listingId));
    expect(replayed).toEqual(after);
    const inventory = await catalogInventory(db, manifest, replay.approved);
    expect(inventory.problems).toEqual([]);
    expect(inventory.derivedRecordsOutsideManifest).toBe(0);
    expect(inventory.summary["listing:current-reviewed"]).toBe(1);
    expect(
      inventory.entries.find((e) => e.sourceKey === approvedKey),
    ).toMatchObject({ group: "current-reviewed", entityId: listingId });
    await expect(catalogInventory(db, manifest, [])).resolves.toMatchObject({
      problems: expect.arrayContaining(["approved-json-count"]),
    });
  }, 60000);
  it("records audited evidence and refuses a sync that would retire a published record", async () => {
    const audits = await db
      .select()
      .from(schema.listingAuditEvents)
      .where(eq(schema.listingAuditEvents.listingId, listingId));
    expect(audits.some((a) => a.toStatus === "approved")).toBe(true);
    expect(audits.every((a) => a.actorUserId === actorId)).toBe(true);
    expect(
      (await db.select().from(schema.seedEvidence)).length,
    ).toBeGreaterThan(0);
    const beforeRuns = await db.select().from(schema.ingestionRuns);
    const manifest = await review();
    control.drop = approvedKey;
    try {
      // A reacquisition that loses an identity cannot validate the old review.
      await expect(
        importRepositoryCatalog(db, actorId, manifest, recordings, {
          now: later(),
        }),
      ).rejects.toThrow("catalog-source-mismatch");
      const reduced = await review();
      await expect(
        importRepositoryCatalog(db, actorId, reduced, recordings, {
          now: later(),
        }),
      ).rejects.toThrow("catalog-sync-review-required");
      expect(await db.select().from(schema.ingestionRuns)).toEqual(beforeRuns);
      const [still] = await db
        .select()
        .from(schema.derivedRecords)
        .where(eq(schema.derivedRecords.sourceKey, approvedKey));
      expect(still!.state).toBe("active");
    } finally {
      control.drop = undefined;
    }
  }, 60000);
  it("rolls back missing approved targets rather than counting a registry rejection as a duplicate", async () => {
    control.invalid = true;
    const manifest = await review("synthetic-new");
    const beforeRuns = await db.select().from(schema.ingestionRuns);
    await expect(
      importRepositoryCatalog(db, actorId, manifest, recordings, {
        now: later(),
      }),
    ).rejects.toThrow("catalog-target-missing");
    expect(await db.select().from(schema.ingestionRuns)).toEqual(beforeRuns);
  }, 60000);
});

describe.sequential(
  "reviewed editorial in the catalog transaction (prompt 60)",
  () => {
    const sourceId = "reverse-interview" as const;
    const sourceKey = "guide:README.md";
    // The previous block leaves its synthetic invalid record switched on.
    beforeAll(() => {
      control.invalid = false;
    });
    async function reviewedEditorial(): Promise<EditorialFile> {
      const entry = (await readRepositoryCatalog(recordings)).entries.find(
        (e) => e.sourceId === sourceId && e.sourceKey === sourceKey,
      );
      const bytes = await readFile(
        join(
          recordings,
          sourceId,
          INGESTION_SOURCES[sourceId].pinnedCommit,
          "files",
          "README.md",
        ),
      );
      const copy = {
        summary:
          "Synthetic reviewed overview of a community list of questions to ask an employer.",
        coverage: ["Questions about the role", "Questions about the team"],
        practice:
          "Pick five questions that matter to you and ask what remains.",
        limitations: "Questions only, with no guidance on judging answers.",
        access: "Free README on GitHub, CC BY-SA 4.0.",
      };
      return editorialFile.parse({
        version: 1,
        entries: [
          {
            sourceId,
            sourceKey,
            contentHash: entry!.contentHash,
            competencies: [],
            dispositionReason: "Synthetic reviewed editorial fixture",
            editorial: {
              version: 1,
              reviewedAt: now.toISOString(),
              sourceContentHash: entry!.contentHash,
              levels: [],
              format: "question-list",
              locales: Object.fromEntries(
                EDITORIAL_LOCALES.map((locale) => [locale, copy]),
              ),
              evidence: [
                {
                  claim: "summary",
                  path: "README.md",
                  sha256: createHash("sha256").update(bytes).digest("hex"),
                  locator: "opening paragraph",
                },
              ],
            },
          },
        ],
      });
    }
    const listingRow = async () => {
      const [derived] = await db
        .select()
        .from(schema.derivedRecords)
        .where(
          and(
            eq(schema.derivedRecords.sourceRepo, sourceId),
            eq(schema.derivedRecords.sourceKey, sourceKey),
          ),
        );
      const [row] = await db
        .select()
        .from(schema.listings)
        .where(eq(schema.listings.id, derived!.entityId));
      return row!;
    };

    it("rolls back in dry-run, applies once, and replays without a version change", async () => {
      const editorial = await verifyEditorialEvidence(
        await reviewedEditorial(),
        recordings,
      );
      const manifest = await review(sourceKey);
      const dry = await importRepositoryCatalog(
        db,
        actorId,
        manifest,
        recordings,
        {
          now: later(),
          dryRun: true,
          editorial,
        },
      );
      expect(dry.editorial).toEqual({
        enriched: 1,
        unchanged: 0,
        notApproved: 0,
      });
      const imported = await importRepositoryCatalog(
        db,
        actorId,
        manifest,
        recordings,
        { now: later(), editorial },
      );
      expect(imported.editorial.enriched).toBe(1);
      const applied = await listingRow();
      expect(applied.status).toBe("approved");
      expect(applied.attribution.section).toBe("share-alike");
      expect(applied.editorial).toMatchObject({ format: "question-list" });
      const replay = await importRepositoryCatalog(
        db,
        actorId,
        manifest,
        recordings,
        { now: later(), editorial },
      );
      expect(replay.editorial).toEqual({
        enriched: 0,
        unchanged: 1,
        notApproved: 0,
      });
      expect(await listingRow()).toEqual(applied);
      const inventory = await catalogInventory(
        db,
        manifest,
        replay.approved,
        editorial,
      );
      expect(inventory.problems, inventory.problems.join(",")).toEqual([]);
      expect(inventory.summary["listing:editorial-current"]).toBe(1);
    }, 120000);

    it("keeps reviewed editorial through an ordinary re-sync and skips unapproved identities", async () => {
      const before = await listingRow();
      await runSourceSync(db, {
        sourceId,
        trigger: "cli",
        fetcher: createRecordedFetcher(recordings),
        now: () => later(),
      });
      const after = await listingRow();
      expect(after.editorial).toEqual(before.editorial);
      const pending = await importRepositoryCatalog(
        db,
        actorId,
        await review(),
        recordings,
        { now: later(), editorial: await reviewedEditorial() },
      );
      expect(pending.editorial).toEqual({
        enriched: 0,
        unchanged: 0,
        notApproved: 1,
      });
    }, 120000);

    it("refuses tampered evidence, unlisted paths and stale hashes before writing", async () => {
      const tampered = await reviewedEditorial();
      tampered.entries[0]!.editorial.evidence[0]!.sha256 = "0".repeat(64);
      await expect(
        verifyEditorialEvidence(tampered, recordings),
      ).rejects.toThrow("editorial-evidence-hash");
      const unlisted = await reviewedEditorial();
      unlisted.entries[0]!.editorial.evidence[0]!.path =
        "translations/FRENCH.md";
      await expect(
        verifyEditorialEvidence(unlisted, recordings),
      ).rejects.toThrow("editorial-evidence-path");
      const stale = await reviewedEditorial();
      stale.entries[0]!.contentHash = "1".repeat(64);
      stale.entries[0]!.editorial.sourceContentHash = "1".repeat(64);
      const beforeRuns = await db.select().from(schema.ingestionRuns);
      await expect(
        importRepositoryCatalog(
          db,
          actorId,
          await review(sourceKey),
          recordings,
          {
            now: later(),
            editorial: stale,
          },
        ),
      ).rejects.toThrow("catalog-editorial-mismatch");
      expect(await db.select().from(schema.ingestionRuns)).toEqual(beforeRuns);
    }, 120000);

    it("preserves a stored review until an explicit newer revision names its exact hash", async () => {
      const before = await listingRow();
      const revision = await reviewedEditorial();
      const entry = revision.entries[0]!;
      entry.editorial.locales.en.practice =
        "Synthetic revised advice used only by the conflict regression test.";
      entry.editorial.reviewedAt = new Date(
        now.getTime() + 60000,
      ).toISOString();
      const manifest = await review(sourceKey);
      const auditsBefore = await db.select().from(schema.listingAuditEvents);
      await expect(
        applyCatalogEditorial(db, actorId, revision, manifest),
      ).rejects.toThrow("catalog-editorial-conflict");
      expect(await listingRow()).toEqual(before);
      expect(await db.select().from(schema.listingAuditEvents)).toEqual(
        auditsBefore,
      );

      entry.replacesEditorialHash = "0".repeat(64);
      await expect(
        applyCatalogEditorial(db, actorId, revision, manifest),
      ).rejects.toThrow("catalog-editorial-conflict");
      entry.replacesEditorialHash = editorialHash(before.editorial!);
      entry.editorial.reviewedAt = now.toISOString();
      await expect(
        applyCatalogEditorial(db, actorId, revision, manifest),
      ).rejects.toThrow("catalog-editorial-conflict");

      entry.editorial.reviewedAt = new Date(
        now.getTime() + 60000,
      ).toISOString();
      expect(
        await db.transaction((tx) =>
          applyCatalogEditorial(
            tx as unknown as typeof db,
            actorId,
            revision,
            manifest,
          ),
        ),
      ).toEqual({ enriched: 1, unchanged: 0, notApproved: 0 });
      const revised = await listingRow();
      expect(revised.version).toBe(before.version + 1);
      expect(revised.editorial).toEqual(entry.editorial);
      expect(
        await db.transaction((tx) =>
          applyCatalogEditorial(
            tx as unknown as typeof db,
            actorId,
            revision,
            manifest,
          ),
        ),
      ).toEqual({ enriched: 0, unchanged: 1, notApproved: 0 });
      expect(await listingRow()).toEqual(revised);
      await expect(
        applyCatalogEditorial(db, actorId, await reviewedEditorial(), manifest),
      ).rejects.toThrow("catalog-editorial-conflict");
      expect(await listingRow()).toEqual(revised);
    }, 120000);

    it("exports the stored newer review and replays without granting replacement authority", async () => {
      const template = await reviewedEditorial();
      template.entries[0]!.replacesEditorialHash = "0".repeat(64);
      const manifest = await review(sourceKey);
      const before = await listingRow();
      const auditsBefore = await db.select().from(schema.listingAuditEvents);
      const exported = await exportCatalogEditorial(
        db,
        template,
        manifest,
        recordings,
      );
      expect(exported.entries).toHaveLength(1);
      expect(exported.entries[0]!.editorial).toEqual(before.editorial);
      expect(exported.entries[0]).not.toHaveProperty("replacesEditorialHash");
      expect(exported.entries[0]!.editorial).not.toEqual(
        template.entries[0]!.editorial,
      );
      expect(
        await exportCatalogEditorial(db, template, manifest, recordings),
      ).toEqual(exported);
      expect(
        await db.transaction((tx) =>
          applyCatalogEditorial(
            tx as unknown as typeof db,
            actorId,
            exported,
            manifest,
          ),
        ),
      ).toEqual({ enriched: 0, unchanged: 1, notApproved: 0 });
      expect(await listingRow()).toEqual(before);
      expect(await db.select().from(schema.listingAuditEvents)).toEqual(
        auditsBefore,
      );

      await expect(
        exportCatalogEditorial(
          db,
          { version: 1, entries: [] },
          manifest,
          recordings,
        ),
      ).rejects.toThrow("editorial-export-metadata-missing");
      const stale = structuredClone(template);
      stale.entries[0]!.contentHash = "f".repeat(64);
      await expect(
        exportCatalogEditorial(db, stale, manifest, recordings),
      ).rejects.toThrow("editorial-export-stale");
      await expect(
        exportCatalogEditorial(
          db,
          { version: 1, entries: [...template.entries, ...template.entries] },
          manifest,
          recordings,
        ),
      ).rejects.toThrow("editorial-export-duplicate");
    }, 120000);

    it("fails the export CLI when no output path is explicit", () => {
      const result = spawnSync(
        process.execPath,
        [
          "scripts/run-prepkit-ingestion.mjs",
          "scripts/prepkit-seed/cli.ts",
          "editorial-export",
        ],
        {
          cwd: process.cwd(),
          env: { ...process.env, DATABASE_URL: url },
          encoding: "utf8",
        },
      );
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}\n${result.stderr}`).toContain(
        "editorial-export-output-required",
      );
    }, 30000);

    it("fails closed on a structurally stored but schema-invalid review", async () => {
      const manifest = await review(sourceKey);
      const template = await reviewedEditorial();
      const before = await listingRow();
      const malformed = structuredClone(before.editorial!) as unknown as {
        locales: Record<string, Record<string, unknown>>;
      };
      delete malformed.locales.en!.practice;
      await db
        .update(schema.listings)
        .set({ editorial: malformed as never })
        .where(eq(schema.listings.id, before.id));
      await expect(
        exportCatalogEditorial(db, template, manifest, recordings),
      ).rejects.toThrow("editorial-export-stale");
      await db
        .update(schema.listings)
        .set({ editorial: before.editorial })
        .where(eq(schema.listings.id, before.id));
      expect(await listingRow()).toMatchObject({ editorial: before.editorial });
    }, 120000);

    it("serializes concurrent revisions and rejects the late stale writer", async () => {
      const before = await listingRow();
      const manifest = await review(sourceKey);
      const revisions = await Promise.all(
        ["first", "second"].map(async (label, index) => {
          const revision = await reviewedEditorial();
          revision.entries[0]!.replacesEditorialHash = editorialHash(
            before.editorial!,
          );
          revision.entries[0]!.editorial.reviewedAt = new Date(
            Date.parse(before.editorial!.reviewedAt) + (index + 1) * 60000,
          ).toISOString();
          revision.entries[0]!.editorial.locales.en.practice =
            `Synthetic ${label} concurrent revision with a distinct exercise.`;
          return revision;
        }),
      );
      const results = await Promise.allSettled(
        revisions.map((revision) =>
          applyCatalogEditorial(db, actorId, revision, manifest),
        ),
      );
      expect(
        results.filter((result) => result.status === "fulfilled"),
      ).toHaveLength(1);
      expect(
        results.filter((result) => result.status === "rejected"),
      ).toHaveLength(1);
      const after = await listingRow();
      expect(after.version).toBe(before.version + 1);
      expect([
        revisions[0]!.entries[0]!.editorial,
        revisions[1]!.entries[0]!.editorial,
      ]).toContainEqual(after.editorial);
      const countRows = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.listingAuditEvents)
        .where(
          and(
            eq(schema.listingAuditEvents.listingId, before.id),
            eq(schema.listingAuditEvents.version, after.version),
          ),
        );
      expect(countRows[0]?.count).toBe(1);
    }, 120000);
  },
);

describe.sequential(
  "content-depth field backfill and link quarantine (2026-12-10)",
  () => {
    const sourceId = "javascript-algorithms";
    let sourceKey: string;
    beforeAll(() => {
      control.invalid = false;
      control.enrich = false;
      control.drop = undefined;
    });
    async function listingFor(key: string) {
      const [derived] = await db
        .select()
        .from(schema.derivedRecords)
        .where(
          and(
            eq(schema.derivedRecords.sourceRepo, sourceId),
            eq(schema.derivedRecords.sourceKey, key),
          ),
        );
      const [row] = await db
        .select()
        .from(schema.listings)
        .where(eq(schema.listings.id, derived!.entityId));
      const tags = await db
        .select({ id: schema.listingTags.topicId })
        .from(schema.listingTags)
        .where(eq(schema.listingTags.listingId, row!.id));
      return {
        derived: derived!,
        row: row!,
        tags: tags.map((t) => t.id).sort(),
      };
    }
    function reviewed(contentHash: string): BackfillFile {
      const evidence = [
        {
          rule: "technique-heading-topic",
          path: "src/algorithms/synthetic/README.md",
          commit: INGESTION_SOURCES[sourceId].pinnedCommit,
          fileSha256: null,
          line: 3,
          locator: "Dynamic Programming",
        },
      ];
      const base = {
        rulesSha256: "a".repeat(64),
        overridesSha256: "0".repeat(64),
        entries: [
          {
            sourceId,
            sourceKey,
            contentHash,
            publisher: null,
            type: null,
            difficulty: null,
            tags: [{ id: "dynamic-programming" as const, evidence }],
            roles: [],
            languages: [],
          },
        ],
      };
      const reviewHash = backfillReviewHash(base);
      return {
        version: 1,
        run: "content-depth-2026-12-10",
        ...base,
        reviewHash,
        review: {
          status: "approved",
          reviewedHash: reviewHash,
          reviewedAt: now.toISOString(),
          reason: "Synthetic exact-hash backfill review",
        },
      };
    }

    it("applies reviewed facts through the audited writer, keeps IDs and replays as a no-op", async () => {
      const manifest = await review();
      sourceKey = manifest.entries.find(
        (e) => e.sourceId === sourceId,
      )!.sourceKey;
      const approvedManifest = await review(sourceKey);
      await importRepositoryCatalog(db, actorId, approvedManifest, recordings, {
        now: later(),
      });
      const before = await listingFor(sourceKey);
      expect(before.row.status).toBe("approved");
      expect(before.tags).not.toContain("dynamic-programming");
      const entry = approvedManifest.entries.find(
        (e) => e.sourceKey === sourceKey,
      )!;
      const file = reviewed(entry.contentHash);
      await importRepositoryCatalog(db, actorId, approvedManifest, recordings, {
        now: later(),
        dryRun: true,
        backfill: file,
      });
      expect(await listingFor(sourceKey)).toEqual(before);
      const imported = await importRepositoryCatalog(
        db,
        actorId,
        approvedManifest,
        recordings,
        { now: later(), backfill: file },
      );
      expect(imported.backfill).toMatchObject({
        applied: 1,
        linkQuarantined: [],
        editorSkipped: [],
        fields: { tags: 1 },
      });
      const after = await listingFor(sourceKey);
      expect(after.row.id).toBe(before.row.id);
      expect(after.row.slug).toBe(before.row.slug);
      expect(after.row.status).toBe("approved");
      expect(after.row.difficulty).toBe("unknown");
      expect(after.tags).toEqual(
        [...before.tags, "dynamic-programming"].sort(),
      );
      const audits = await db
        .select()
        .from(schema.listingAuditEvents)
        .where(eq(schema.listingAuditEvents.listingId, after.row.id));
      expect(audits.filter((a) => a.reason === BACKFILL_REASON)).toHaveLength(
        1,
      );
      const exported = imported.approved.find(
        (record) => record.data.slug === after.row.slug,
      );
      expect(exported?.evidence.sourceFacts).toMatchObject({
        fieldBackfill: { run: "content-depth-2026-12-10" },
      });
      const replay = await importRepositoryCatalog(
        db,
        actorId,
        approvedManifest,
        recordings,
        { now: later(), backfill: file },
      );
      expect(replay.backfill).toMatchObject({
        applied: 0,
        linkQuarantined: [],
      });
      expect(await listingFor(sourceKey)).toEqual(after);
      await expect(
        importRepositoryCatalog(db, actorId, approvedManifest, recordings, {
          now: later(),
          backfill: reviewed("f".repeat(64)),
        }),
      ).rejects.toThrow("catalog-backfill-stale");
      expect(await listingFor(sourceKey)).toEqual(after);
    }, 120000);

    it("retires a published listing whose link failed the recheck, once", async () => {
      const manifest = await review();
      for (const entry of manifest.entries)
        if (entry.sourceKey === sourceKey)
          entry.link = {
            url: entry.url,
            checkedAt: now.toISOString(),
            status: "broken",
            httpStatus: 410,
            reviewRequired: true,
          };
      const result = await importRepositoryCatalog(
        db,
        actorId,
        manifest,
        recordings,
        {
          now: later(),
        },
      );
      const after = await listingFor(sourceKey);
      expect(result.backfill.linkQuarantined).toEqual([after.row.slug]);
      expect(result.backfill.editorSkipped).toEqual([]);
      expect(after.row.status).toBe("retired");
      expect(after.derived.state).toBe("quarantined");
      const audits = await db
        .select()
        .from(schema.listingAuditEvents)
        .where(eq(schema.listingAuditEvents.listingId, after.row.id));
      expect(
        audits.filter((a) => a.reason === LINK_QUARANTINE_REASON),
      ).toHaveLength(1);
      const replay = await importRepositoryCatalog(
        db,
        actorId,
        manifest,
        recordings,
        {
          now: later(),
        },
      );
      expect(replay.backfill.linkQuarantined).toEqual([]);
      expect(await listingFor(sourceKey)).toEqual(after);
    }, 120000);
  },
);
