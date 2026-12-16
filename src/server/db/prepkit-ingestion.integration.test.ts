/** @vitest-environment node */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const parserControl = vi.hoisted(() => ({ result: null as unknown }));
vi.mock("@/lib/prepkit/ingestion-parsers", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/lib/prepkit/ingestion-parsers")>();
  return {
    ...original,
    parseSource: (...args: Parameters<typeof original.parseSource>) =>
      parserControl.result === null
        ? original.parseSource(...args)
        : (parserControl.result as ReturnType<typeof original.parseSource>),
  };
});

import { INGESTION_SOURCES, gitBlobSha } from "@/lib/prepkit/ingestion";
import * as schema from "@/server/db/schema";
import {
  derivedRecordsForCommit,
  ingestionHealth,
  recoverAbandonedRuns,
  requestManualSync,
  resolveDeadLetter,
  runIngestionJobs,
  runSourceSync,
} from "@/server/prepkit/ingestion";
import { createRecordedFetcher } from "@/server/prepkit/ingestion-fetch";
import { applyTestSchema } from "@/test/db-schema";
import { drizzle } from "drizzle-orm/postgres-js";
import { runPrepkitIngestionDryRun } from "../../../scripts/prepkit-ingestion-dry-run";

const databaseUrl = process.env.TEST_DATABASE_URL;
let sql: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle<typeof schema>>;

beforeAll(async () => {
  if (!databaseUrl) {
    throw new Error(
      "TEST_DATABASE_URL is required for PrepKit ingestion integration tests",
    );
  }
  sql = postgres(databaseUrl, { prepare: false, max: 2, onnotice: () => {} });
  await applyTestSchema(sql);
  for (const script of [
    "scripts/seed-prepkit-registries.mjs",
    "scripts/seed-prepkit-company-policies.mjs",
  ]) {
    execFileSync(process.execPath, [script], {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: "pipe",
    });
  }
  db = drizzle(sql, { schema });
}, 30_000);

afterAll(async () => {
  await sql?.end({ timeout: 5 });
});

describe.sequential(
  "PrepKit ingestion database, recovery, and publication contract",
  () => {
    it("declares every migration trigger and reports deterministic empty health", async () => {
      const migration = readFileSync(
        "drizzle/0013_prepkit_ingestion.sql",
        "utf8",
      );
      for (const fragment of [
        "prepkit_ingestion_runs",
        "prepkit_source_snapshots",
        "prepkit_ingestion_run_transition",
        "prepkit_ingestion_append_only",
        "prepkit_derived_record_rights",
        "prepkit_ingestion_runs_active_uniq",
      ]) {
        expect(migration).toContain(fragment);
      }
      const empty = await ingestionHealth(
        db,
        new Date("2026-09-26T00:00:00.000Z"),
      );
      expect(empty).toHaveLength(14);
      expect(
        empty.every(
          (row) =>
            row.lastRun === null &&
            row.stale &&
            row.activeRecords === 0 &&
            row.openDeadLetter === null,
        ),
      ).toBe(true);
    });

    it("runs recorded sources twice and proves rollback, retries, dead letters, admin audit, health, and attribution", async () => {
      await runPrepkitIngestionDryRun({
        databaseUrl,
        recordings: "quality/ingestion-recordings",
        requireNamedDatabase: false,
      });
      const [counts] = await sql<
        [{ runs: number; snapshots: number; audit: number; users: number }]
      >`
      select
        (select count(*)::int from prepkit_ingestion_runs) as runs,
        (select count(*)::int from prepkit_source_snapshots) as snapshots,
        (select count(*)::int from prepkit_ingestion_audit_events) as audit,
        (select count(*)::int from users where email like 'ingest-%@example.invalid') as users
    `;
      expect(counts).toMatchObject({
        runs: expect.any(Number),
        snapshots: expect.any(Number),
        audit: expect.any(Number),
        users: 2,
      });
      expect(counts.runs).toBeGreaterThan(28);
      expect(counts.snapshots).toBeGreaterThan(0);
      expect(counts.audit).toBeGreaterThan(0);

      const recorded = createRecordedFetcher(
        path.join(process.cwd(), "quality/ingestion-recordings"),
      );
      for (const [index, sourceId] of [
        "javascript-algorithms",
        "tech-interview-handbook",
        "data-engineering-roadmap",
      ].entries()) {
        const definition =
          INGESTION_SOURCES[sourceId as keyof typeof INGESTION_SOURCES];
        const originalCommit = definition.pinnedCommit;
        const nextCommit = String(index + 1).repeat(40);
        (definition as { pinnedCommit: string }).pinnedCommit = nextCommit;
        try {
          const commitFetcher = {
            ...recorded,
            headCommit: async () => nextCommit,
            tree: async () => recorded.tree(definition, originalCommit),
            file: async (
              _definition: typeof definition,
              _commit: string,
              filePath: string,
              maxBytes: number,
            ) => recorded.file(definition, originalCommit, filePath, maxBytes),
          };
          const changedCommit = await runSourceSync(db, {
            sourceId: definition.id,
            trigger: "cli",
            fetcher: commitFetcher,
            now: () => new Date(`2026-09-26T0${index + 1}:00:00.000Z`),
          });
          expect(changedCommit.status).toBe("succeeded");
          expect(changedCommit.counts.updated).toBeGreaterThan(0);
        } finally {
          (definition as { pinnedCommit: string }).pinnedCommit =
            originalCommit;
        }
      }

      const questionDefinition = INGESTION_SOURCES["tech-interview-handbook"];
      const questionPath = questionDefinition.fetchPaths[0] as string;
      const originalQuestionCommit = questionDefinition.pinnedCommit;
      const emptyCommit = "4".repeat(40);
      const emptyBytes = new TextEncoder().encode("{}");
      const licenseBytes = await recorded.file(
        questionDefinition,
        originalQuestionCommit,
        questionDefinition.licensePath,
        65_536,
      );
      const originalTree = await recorded.tree(
        questionDefinition,
        originalQuestionCommit,
      );
      const licenseEntry = originalTree.find(
        (entry) => entry.path === questionDefinition.licensePath,
      );
      expect(licenseEntry).toBeDefined();
      (questionDefinition as { pinnedCommit: string }).pinnedCommit =
        emptyCommit;
      try {
        // Only the question file empties; the handbook guide pages stay.
        const emptyFetcher = {
          mode: "recorded" as const,
          headCommit: async () => emptyCommit,
          tree: async () =>
            originalTree.map((entry) =>
              entry.path === questionPath
                ? {
                    path: questionPath,
                    sha: gitBlobSha(emptyBytes),
                    size: emptyBytes.length,
                  }
                : entry,
            ),
          file: async (
            definition: typeof questionDefinition,
            _commit: string,
            filePath: string,
            maxBytes: number,
          ) =>
            filePath === questionDefinition.licensePath
              ? licenseBytes
              : filePath === questionPath
                ? emptyBytes
                : recorded.file(
                    definition,
                    originalQuestionCommit,
                    filePath,
                    maxBytes,
                  ),
        };
        const removed = await runSourceSync(db, {
          sourceId: questionDefinition.id,
          trigger: "cli",
          fetcher: emptyFetcher,
        });
        expect(removed.counts.retired).toBeGreaterThan(0);
      } finally {
        (questionDefinition as { pinnedCommit: string }).pinnedCommit =
          originalQuestionCommit;
      }
      const reappeared = await runSourceSync(db, {
        sourceId: questionDefinition.id,
        trigger: "cli",
        fetcher: recorded,
      });
      expect(reappeared.counts.updated).toBeGreaterThan(0);

      const [admin] = await sql<
        { id: string }[]
      >`select id::text from users where email = 'ingest-admin@example.invalid'`;
      expect(admin).toBeDefined();
      await expect(
        requestManualSync(db, {
          actorUserId: admin?.id ?? "",
          sourceId: "javascript-algorithms",
          idempotencyKey: "admin-sync-0001",
          reason: "different input",
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" });

      const [resolved] = await sql<
        { id: string }[]
      >`select id::text from prepkit_ingestion_dead_letters where resolved_at is not null limit 1`;
      await expect(
        resolveDeadLetter(db, {
          actorUserId: admin?.id ?? "",
          deadLetterId: resolved?.id ?? "00000000-0000-4000-8000-000000000000",
          note: "Already resolved",
        }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });

      const all = await derivedRecordsForCommit(db, "system-design-primer");
      expect(all.length).toBeGreaterThan(0);
      await expect(
        derivedRecordsForCommit(
          db,
          "system-design-primer",
          all[0]?.sourceCommit,
        ),
      ).resolves.toHaveLength(all.length);

      await sql`insert into prepkit_ingestion_runs (source_repo, trigger, status, attempt, pinned_commit, started_at) values ('system-design-primer','cli','running',1,${"a".repeat(40)},'2026-09-01T00:00:00Z')`;
      await expect(
        recoverAbandonedRuns(db, new Date("2026-09-26T00:00:00.000Z")),
      ).resolves.toBe(1);
      await expect(
        recoverAbandonedRuns(db, new Date("2026-09-26T00:00:00.000Z")),
      ).resolves.toBe(0);
    }, 60_000);

    it("covers registry rejection, listing retirement, snapshot conflicts, run conflicts, and fail-closed errors", async () => {
      const recorded = createRecordedFetcher(
        path.join(process.cwd(), "quality/ingestion-recordings"),
      );

      parserControl.result = {
        records: [
          {
            kind: "listing",
            key: "coverage:role-listing",
            sourcePath: "README.md",
            title: "Role listing",
            description: "A deterministic listing for relation coverage.",
            url: "https://example.org/role-listing",
            type: "resource",
            priceModel: "free",
            categories: ["algorithms"],
            tags: ["arrays"],
            roles: ["software-engineer"],
            languages: ["javascript"],
          },
        ],
        rejections: [],
      };
      const roleListing = await runSourceSync(db, {
        sourceId: "javascript-algorithms",
        trigger: "cli",
        fetcher: recorded,
      });
      expect(roleListing.status).toBe("succeeded");
      const [roleJoin] = await sql<
        { roleId: string }[]
      >`select role_id as "roleId" from prepkit_listing_roles where role_id = 'software-engineer' limit 1`;
      expect(roleJoin?.roleId).toBe("software-engineer");

      parserControl.result = {
        records: [
          {
            kind: "listing",
            key: "coverage:unknown-role",
            sourcePath: "README.md",
            title: "Rejected listing",
            description: "This record uses an unknown registry value.",
            url: "https://example.org/rejected-listing",
            type: "resource",
            priceModel: "free",
            categories: ["algorithms"],
            tags: [],
            roles: ["not-a-role"],
            languages: [],
          },
        ],
        rejections: [],
      };
      const rejected = await runSourceSync(db, {
        sourceId: "javascript-algorithms",
        trigger: "cli",
        fetcher: recorded,
      });
      expect(rejected).toMatchObject({
        status: "succeeded",
        counts: { rejected: 1, retired: expect.any(Number) },
        rejections: { "unknown-registry-value": 1 },
      });
      expect(rejected.counts.retired).toBeGreaterThan(0);

      parserControl.result = {
        records: [
          {
            kind: "roadmap",
            key: "coverage:topic-roadmap",
            sourcePath: "roadmap.yaml",
            title: "Topic roadmap",
            description: "A deterministic roadmap for registry coverage.",
            roleId: "software-engineer",
            topicId: "arrays",
            root: {
              key: "root",
              title: "Root",
              directAnswer: "Root answer.",
              children: [],
            },
          },
        ],
        rejections: [],
      };
      const topicRoadmap = await runSourceSync(db, {
        sourceId: "data-engineering-roadmap",
        trigger: "cli",
        fetcher: recorded,
      });
      expect(topicRoadmap.status).toBe("succeeded");
      parserControl.result = null;

      const reactivatedListing = await runSourceSync(db, {
        sourceId: "javascript-algorithms",
        trigger: "cli",
        fetcher: recorded,
      });
      expect(reactivatedListing.counts.updated).toBeGreaterThan(0);

      const conflictDefinition = INGESTION_SOURCES["system-design-primer"];
      const originalCommit = conflictDefinition.pinnedCommit;
      const conflictCommit = "8".repeat(40);
      const priorRun = await sql<
        { id: string }[]
      >`select id::text from prepkit_ingestion_runs where source_repo = ${conflictDefinition.id} and status = 'succeeded' limit 1`;
      await sql`insert into prepkit_source_snapshots (source_repo, commit, file_path, content_hash, git_blob_sha, byte_size, run_id) values (${conflictDefinition.id}, ${conflictCommit}, ${conflictDefinition.licensePath}, ${"0".repeat(64)}, ${"a".repeat(40)}, 1, ${(priorRun[0] as { id: string }).id}::uuid)`;
      (conflictDefinition as { pinnedCommit: string }).pinnedCommit =
        conflictCommit;
      try {
        const remapped = {
          ...recorded,
          headCommit: async () => conflictCommit,
          tree: async () => recorded.tree(conflictDefinition, originalCommit),
          file: async (
            _definition: typeof conflictDefinition,
            _commit: string,
            filePath: string,
            maxBytes: number,
          ) =>
            recorded.file(
              conflictDefinition,
              originalCommit,
              filePath,
              maxBytes,
            ),
        };
        await expect(
          runSourceSync(db, {
            sourceId: conflictDefinition.id,
            trigger: "cli",
            fetcher: remapped,
          }),
        ).resolves.toMatchObject({ errorCode: "hash-mismatch" });
      } finally {
        (conflictDefinition as { pinnedCommit: string }).pinnedCommit =
          originalCommit;
      }

      const licenseDefinition =
        INGESTION_SOURCES["coding-interview-university"];
      const originalLicenseCommit = licenseDefinition.pinnedCommit;
      const licenseConflictCommit = "9".repeat(40);
      await sql`insert into prepkit_source_license_snapshots (source_repo, commit, license_path, sha256, license_text) values (${licenseDefinition.id}, ${licenseConflictCommit}, ${licenseDefinition.licensePath}, ${"0".repeat(64)}, 'conflicting fixture license')`;
      (licenseDefinition as { pinnedCommit: string }).pinnedCommit =
        licenseConflictCommit;
      try {
        const remapped = {
          ...recorded,
          headCommit: async () => licenseConflictCommit,
          tree: async () =>
            recorded.tree(licenseDefinition, originalLicenseCommit),
          file: async (
            _definition: typeof licenseDefinition,
            _commit: string,
            filePath: string,
            maxBytes: number,
          ) =>
            recorded.file(
              licenseDefinition,
              originalLicenseCommit,
              filePath,
              maxBytes,
            ),
        };
        await expect(
          runSourceSync(db, {
            sourceId: licenseDefinition.id,
            trigger: "cli",
            fetcher: remapped,
          }),
        ).resolves.toMatchObject({ errorCode: "license-mismatch" });
      } finally {
        (licenseDefinition as { pinnedCommit: string }).pinnedCommit =
          originalLicenseCommit;
      }

      for (const thrown of [
        new Error("synthetic failure"),
        "non-error failure",
      ]) {
        const outcome = await runSourceSync(db, {
          sourceId: "free-programming-books",
          trigger: "cli",
          fetcher: {
            ...recorded,
            tree: async () => Promise.reject(thrown),
          },
        });
        expect(outcome).toMatchObject({
          status: "failed",
          errorCode: "write-failed",
        });
      }

      await sql`insert into prepkit_ingestion_runs (source_repo, trigger, status, attempt, pinned_commit, started_at) values ('free-programming-books','cli','running',1,${INGESTION_SOURCES["free-programming-books"].pinnedCommit},'2026-09-26T00:00:00Z')`;
      await expect(
        runIngestionJobs(
          db,
          [
            {
              sourceId: "free-programming-books",
              trigger: "cli",
              attempt: 1,
            },
          ],
          { fetcher: recorded },
        ),
      ).resolves.toEqual([]);
      await sql`update prepkit_ingestion_runs set status='failed', finished_at=now(), error_code='write-failed', error_summary='closed test run' where source_repo='free-programming-books' and status='running'`;

      await expect(
        runIngestionJobs(
          db,
          [
            {
              sourceId: "free-programming-books",
              trigger: "manual",
              runId: "00000000-0000-4000-8000-000000000099",
              attempt: 1,
            },
          ],
          { fetcher: recorded },
        ),
      ).resolves.toEqual([]);

      const [admin] = await sql<
        { id: string }[]
      >`select id::text from users where email = 'ingest-admin@example.invalid'`;
      const queued = await requestManualSync(db, {
        actorUserId: (admin as { id: string }).id,
        sourceId: "system-design-primer",
        idempotencyKey: "coverage-queued-1",
        reason: "Exercise the active-run conflict",
      });
      await expect(
        requestManualSync(db, {
          actorUserId: (admin as { id: string }).id,
          sourceId: "system-design-primer",
          idempotencyKey: "coverage-queued-2",
          reason: "Exercise the active-run conflict",
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
      await expect(
        runSourceSync(db, {
          sourceId: "system-design-primer",
          trigger: "manual",
          runId: queued.runId,
          fetcher: recorded,
        }),
      ).resolves.toMatchObject({ status: "succeeded" });
    }, 60_000);
  },
);
