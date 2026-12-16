import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import {
  INGESTION_SOURCES,
  INGESTION_SOURCE_IDS,
  IngestionError,
  assertSourceIngestible,
} from "../src/lib/prepkit/ingestion";
import * as schema from "../src/server/db/schema";
import {
  ingestionHealth,
  processQueuedRuns,
  requestManualSync,
  resolveDeadLetter,
  runIngestionJobs,
  runSourceSync,
} from "../src/server/prepkit/ingestion";
import {
  type SourceFetcher,
  createRecordedFetcher,
} from "../src/server/prepkit/ingestion-fetch";

/**
 * Deterministic dry run. It replays the checked-in recordings
 * (never the live network) against a disposable database named
 * `prepkit_ingest` that already has every migration plus the registry and
 * question-pattern seeds applied.
 */

const RECORDINGS = "quality/ingestion-recordings";

export async function runPrepkitIngestionDryRun(
  options: {
    databaseUrl?: string;
    recordings?: string;
    requireNamedDatabase?: boolean;
  } = {},
) {
  const url = options.databaseUrl ?? process.env.DATABASE_URL;
  assert(
    url &&
      (options.requireNamedDatabase === false ||
        new URL(url).pathname === "/prepkit_ingest"),
    "Use only the prepkit_ingest disposable database",
  );
  const client = postgres(url, { prepare: false, max: 2, onnotice: () => {} });
  const db = drizzle(client, { schema });
  const fetcher = createRecordedFetcher(options.recordings ?? RECORDINGS);
  const jobs = INGESTION_SOURCE_IDS.map((sourceId) => ({
    sourceId,
    trigger: "cli" as const,
    attempt: 1,
  }));

  const digest = async () => {
    const rows = await db.execute(sql`
      select 'l' as k, id::text, slug, title, description, url, status, source_commit, attribution::text, version::text from prepkit_listings
      union all select 'q', id::text, slug, title, coalesce(body,''), external_url, status, source_commit, attribution::text, version::text from prepkit_questions
      union all select 'r', id::text, slug, title, description, '', status, source_commit, attribution::text, '' from prepkit_roadmaps
      union all select 'n', id::text, roadmap_id::text, title, direct_answer, coalesce(parent_id::text,''), position::text, '', '', '' from prepkit_roadmap_nodes
      union all select 'd', id::text, source_key, entity_id::text, content_hash, state, source_commit, attribution::text, last_synced::text, '' from prepkit_derived_records
      union all select 's', id::text, file_path, content_hash, git_blob_sha, commit, '', '', '', '' from prepkit_source_snapshots
      union all select 'c', listing_id::text, category_id, '', '', '', '', '', '', '' from prepkit_listing_categories
      union all select 't', listing_id::text, topic_id, '', '', '', '', '', '', '' from prepkit_listing_tags
      order by 1, 2, 3, 4`);
    return createHash("sha256").update(JSON.stringify(rows)).digest("hex");
  };

  // 1. First sync of every source.
  const first = await runIngestionJobs(db, jobs, { fetcher, backoffMs: 1 });
  for (const outcome of first) {
    assert.equal(outcome.status, "succeeded", `${outcome.sourceId} first sync`);
  }
  const summary = Object.fromEntries(
    first.map((o) => [o.sourceId, { ...o.counts, rejections: o.rejections }]),
  );
  const firstDigest = await digest();

  // 2. Rerun at the same pinned commits: zero changes.
  const second = await runIngestionJobs(db, jobs, { fetcher, backoffMs: 1 });
  for (const [index, outcome] of second.entries()) {
    const prior = first[index];
    assert(prior);
    assert.equal(outcome.status, "succeeded");
    assert.equal(
      outcome.counts.inserted,
      0,
      `${outcome.sourceId} rerun inserts`,
    );
    assert.equal(
      outcome.counts.updated,
      0,
      `${outcome.sourceId} rerun updates`,
    );
    assert.equal(
      outcome.counts.retired,
      0,
      `${outcome.sourceId} rerun retires`,
    );
    assert.equal(
      outcome.counts.unchanged,
      prior.counts.inserted + prior.counts.updated + prior.counts.unchanged,
    );
  }
  assert.equal(await digest(), firstDigest, "rerun changed derived data");

  // 3. Provenance and attribution on every derived record.
  for (const table of [schema.listings, schema.questions, schema.roadmaps]) {
    const rows = await db.select().from(table);
    assert(rows.length > 0);
    for (const row of rows) {
      assert(row.sourceRepo && /^[a-f0-9]{40}$/.test(row.sourceCommit ?? ""));
      assert(row.license && row.lastSynced);
      const attribution = row.attribution as Record<string, string>;
      assert(attribution.sourceUrl?.startsWith("https://github.com/"));
      assert(
        attribution.party && attribution.notice && attribution.modificationNote,
      );
      assert.equal(row.status, "pending", "ingestion never self-publishes");
    }
  }
  const derived = await db.select().from(schema.derivedRecords);
  for (const row of derived) {
    for (const key of [
      "author",
      "repositoryUrl",
      "licenseName",
      "licenseUrl",
      "licenseText",
    ]) {
      assert(
        (row.attribution as Record<string, string>)[key],
        `payload ${key}`,
      );
    }
  }
  const shareAlike = await db
    .select()
    .from(schema.roadmaps)
    .where(eq(schema.roadmaps.sourceRepo, "coding-interview-university"));
  assert.equal(shareAlike.length, 1);
  assert.equal(
    (shareAlike[0]?.attribution as { section: string }).section,
    "share-alike",
  );
  assert.equal(shareAlike[0]?.license, "cc-by-sa-4.0");
  const neetcode = await db.execute(
    sql`select count(*)::int as n from prepkit_questions where external_url ~* 'neetcode\\.io' or source_repo in ('neetcode-io','developer-roadmap') or body is not null`,
  );
  assert.equal((neetcode[0] as { n: number }).n, 0);

  // 4. LINK-ONLY guard, regardless of configuration.
  const [developerRoadmap] = await db
    .select()
    .from(schema.sourceRepositories)
    .where(eq(schema.sourceRepositories.id, "developer-roadmap"));
  assert(developerRoadmap);
  const spoofed = {
    ...INGESTION_SOURCES["javascript-algorithms"],
    owner: "kamranahmedse",
    repo: "developer-roadmap",
  };
  const cases: Array<
    [typeof spoofed, Parameters<typeof assertSourceIngestible>[1]]
  > = [
    [INGESTION_SOURCES["javascript-algorithms"], developerRoadmap],
    [
      spoofed,
      {
        ...developerRoadmap,
        classification: "EMBED_WITH_ATTRIBUTION",
        licenseId: "mit",
        repositoryUrl: "https://github.com/kamranahmedse/developer-roadmap",
      },
    ],
  ];
  for (const [definition, registry] of cases) {
    assert.throws(
      () => assertSourceIngestible(definition, registry),
      (e: unknown) =>
        e instanceof IngestionError && e.code === "link-only-source",
    );
  }

  // 5. Tampered content fails before any write; nothing is published.
  const tamper = (target: string): SourceFetcher => ({
    ...fetcher,
    async file(definition, commit, path, max) {
      const bytes = await fetcher.file(definition, commit, path, max);
      if (path !== target) return bytes;
      const copy = new Uint8Array(bytes);
      copy[copy.length - 1] = (copy[copy.length - 1] ?? 0) ^ 1;
      return copy;
    },
  });
  const tampered = await runSourceSync(db, {
    sourceId: "tech-interview-handbook",
    trigger: "cli",
    fetcher: tamper("apps/website/contents/_components/QuestionGroups.json"),
  });
  assert.equal(tampered.status, "failed");
  assert.equal(tampered.errorCode, "hash-mismatch");
  assert.equal(await digest(), firstDigest, "a failed run changed data");

  // 6. Retry with backoff, then dead letter after three failures.
  const offline: SourceFetcher = {
    ...fetcher,
    async tree() {
      throw new IngestionError("fetch-failed", "offline");
    },
  };
  const retried = await runIngestionJobs(
    db,
    [{ sourceId: "free-programming-books", trigger: "cli", attempt: 1 }],
    { fetcher: offline, maxAttempts: 3, backoffMs: 1 },
  );
  assert.deepEqual(
    retried.map((o) => o.status),
    ["failed", "failed", "failed"],
  );
  const health = await ingestionHealth(db);
  const books = health.find((h) => h.sourceId === "free-programming-books");
  assert(books?.openDeadLetter && books.openDeadLetter.failedAttempts === 3);
  assert(books.lastSuccessAt && !books.stale);
  assert.equal(await digest(), firstDigest);

  // 7. License drift quarantines and unpublishes; a clean sync restores review.
  const drift: SourceFetcher = {
    ...fetcher,
    async file(definition, commit, path, max) {
      const bytes = await fetcher.file(definition, commit, path, max);
      return path === definition.licensePath &&
        definition.id === "data-engineering-roadmap"
        ? new TextEncoder().encode("All rights reserved.\n")
        : bytes;
    },
    async tree(definition, commit) {
      const entries = await fetcher.tree(definition, commit);
      if (definition.id !== "data-engineering-roadmap") return entries;
      const { gitBlobSha } = await import("../src/lib/prepkit/ingestion");
      return entries.map((e) =>
        e.path === definition.licensePath
          ? {
              ...e,
              sha: gitBlobSha(
                new TextEncoder().encode("All rights reserved.\n"),
              ),
            }
          : e,
      );
    },
  };
  const quarantined = await runSourceSync(db, {
    sourceId: "data-engineering-roadmap",
    trigger: "cli",
    fetcher: drift,
  });
  assert.equal(quarantined.status, "quarantined");
  assert.equal(quarantined.errorCode, "license-mismatch");
  const hidden = await db
    .select({ status: schema.roadmaps.status })
    .from(schema.roadmaps)
    .where(eq(schema.roadmaps.sourceRepo, "data-engineering-roadmap"));
  assert(hidden.length > 0 && hidden.every((r) => r.status === "retired"));
  const restored = await runSourceSync(db, {
    sourceId: "data-engineering-roadmap",
    trigger: "cli",
    fetcher,
  });
  assert.equal(restored.status, "succeeded");
  const back = await db
    .select({ status: schema.roadmaps.status })
    .from(schema.roadmaps)
    .where(eq(schema.roadmaps.sourceRepo, "data-engineering-roadmap"));
  assert(back.every((r) => r.status === "pending"));

  // 8. Manual trigger: admin only, audited, idempotent, claimed by the job.
  const [admin, member] = await db
    .insert(schema.users)
    .values([
      { email: "ingest-admin@example.invalid", name: "Ingestion admin" },
      { email: "ingest-member@example.invalid", name: "Ingestion member" },
    ])
    .returning();
  assert(admin && member);
  await db
    .insert(schema.memberRoles)
    .values({ userId: admin.id, role: "admin" });
  await assert.rejects(
    requestManualSync(db, {
      actorUserId: member.id,
      sourceId: "javascript-algorithms",
      idempotencyKey: "member-attempt-1",
      reason: "Not allowed",
    }),
    (e: unknown) => (e as { code?: string }).code === "FORBIDDEN",
  );
  await assert.rejects(
    requestManualSync(db, {
      actorUserId: admin.id,
      sourceId: "developer-roadmap",
      idempotencyKey: "admin-link-only-1",
      reason: "Must be refused",
    }),
    (e: unknown) => (e as { code?: string }).code === "BAD_REQUEST",
  );
  const request = {
    actorUserId: admin.id,
    sourceId: "javascript-algorithms",
    idempotencyKey: "admin-sync-0001",
    reason: "Recheck after editorial review",
  };
  const queued = await requestManualSync(db, request);
  assert.equal(queued.status, "queued");
  const replay = await requestManualSync(db, request);
  assert.equal(replay.runId, queued.runId);
  assert(replay.replayed);
  const processed = await processQueuedRuns(db, { fetcher, backoffMs: 1 });
  assert.equal(processed.length, 1);
  assert.equal(processed[0]?.status, "succeeded");
  assert.equal(processed[0]?.counts.inserted, 0);
  const requested = await db
    .select()
    .from(schema.ingestionAuditEvents)
    .where(eq(schema.ingestionAuditEvents.action, "sync_requested"));
  assert.equal(requested.length, 1);
  assert.equal(requested[0]?.actorUserId, admin.id);

  // 9. Dead-letter resolution requires an admin and is audited.
  const letter = books.openDeadLetter;
  await assert.rejects(
    resolveDeadLetter(db, {
      actorUserId: member.id,
      deadLetterId: letter.id,
      note: "No",
    }),
  );
  await resolveDeadLetter(db, {
    actorUserId: admin.id,
    deadLetterId: letter.id,
    note: "Network outage confirmed and resolved.",
  });

  // 10. Evidence tables are append-only; finished runs are immutable.
  await assert.rejects(
    db.execute(sql`update prepkit_ingestion_audit_events set reason = 'x'`),
  );
  await assert.rejects(db.execute(sql`delete from prepkit_source_snapshots`));
  await assert.rejects(db.execute(sql`delete from prepkit_derived_records`));
  await assert.rejects(
    db.execute(
      sql`update prepkit_ingestion_runs set status = 'running' where status = 'succeeded'`,
    ),
  );

  console.log(
    JSON.stringify({ firstSync: summary, digest: firstDigest }, null, 2),
  );
  console.log(
    "Ingestion dry run passed: idempotent rerun, provenance, share-alike partition, link-only guard, hash failure, retry and dead letter, license quarantine, manual trigger, and append-only evidence.",
  );
  await client.end();
}

const invokedPath = process.argv[1];
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
  runPrepkitIngestionDryRun().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
