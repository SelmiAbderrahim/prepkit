import "server-only";

import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";

import {
  type AcquisitionSourceDefinition,
  INGESTION_BACKOFF_MS,
  INGESTION_LIMITS,
  INGESTION_MAX_ATTEMPTS,
  INGESTION_SOURCES,
  INGESTION_SOURCE_IDS,
  type IngestListing,
  type IngestQuestion,
  type IngestRecord,
  type IngestRoadmap,
  type IngestRoadmapNode,
  IngestionError,
  type IngestionErrorCode,
  type IngestionSourceDefinition,
  type IngestionSourceId,
  NON_RETRYABLE_ERROR_CODES,
  QUARANTINE_ERROR_CODES,
  type RejectionReason,
  assertDerivedWriteAllowed,
  assertSourceIngestible,
  buildAttribution,
  hashRecord,
  isIngestionSourceId,
  isIngestionStale,
  requiredLicenseText,
  sanitizeErrorSummary,
  sha256Hex,
  sourceFileUrl,
  stableUuid,
} from "@/lib/prepkit/ingestion";
import { parseSource } from "@/lib/prepkit/ingestion-parsers";
import { uniqueSlug } from "@/lib/prepkit/slugs";
import { createInMemoryQueue } from "@/lib/queue";
import type { DB } from "@/server/db/client";
import {
  categories,
  derivedRecords,
  difficultyLevels,
  ingestionAuditEvents,
  ingestionDeadLetters,
  ingestionRuns,
  languages,
  licenses,
  listingCategories,
  listingLanguages,
  listingRoles,
  listingTags,
  listings,
  memberRoles,
  questionPatterns,
  questions,
  roadmapNodes,
  roadmaps,
  roles,
  sourceLicenseSnapshots,
  sourceRepositories,
  sourceSnapshots,
  topics,
} from "@/server/db/schema";
import { type SourceFetcher, verifyBlob } from "./ingestion-fetch";

type Transaction = Parameters<Parameters<DB["transaction"]>[0]>[0];
type Executor = DB | Transaction;

export type SyncTrigger = "schedule" | "manual" | "cli" | "retry";
export type SyncCounts = {
  inserted: number;
  updated: number;
  unchanged: number;
  rejected: number;
  retired: number;
};
export type SyncOutcome = {
  runId: string;
  sourceId: IngestionSourceId;
  status: "succeeded" | "failed" | "quarantined";
  counts: SyncCounts;
  rejections: Record<string, number>;
  errorCode: IngestionErrorCode | null;
};

/** Typed service error for the admin router; messages are translated there. */
export class IngestionServiceError extends Error {
  constructor(
    readonly code: "BAD_REQUEST" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT",
    message: string,
  ) {
    super(message);
    this.name = "IngestionServiceError";
  }
}

const emptyCounts = (): SyncCounts => ({
  inserted: 0,
  updated: 0,
  unchanged: 0,
  rejected: 0,
  retired: 0,
});

function decodeUtf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new IngestionError("parse-failed", "Source file is not valid UTF-8");
  }
}

async function audit(
  database: Executor,
  event: typeof ingestionAuditEvents.$inferInsert,
) {
  await database.insert(ingestionAuditEvents).values(event);
}

async function loadRegistry(database: Executor, sourceId: string) {
  const [row] = await database
    .select({
      id: sourceRepositories.id,
      repositoryUrl: sourceRepositories.repositoryUrl,
      licenseId: sourceRepositories.licenseId,
      classification: sourceRepositories.classification,
    })
    .from(sourceRepositories)
    .where(eq(sourceRepositories.id, sourceId))
    .limit(1);
  // A run is claimed before this read and its FK guarantees the source row.
  return row as NonNullable<typeof row>;
}

// ── Acquisition ─────────────────────────────────────────────────────────

type Acquired = {
  commit: string;
  headCommit: string | null;
  licenseText: string;
  licenseSha256: string;
  files: Map<string, string>;
  metadataPaths: string[];
  snapshots: Array<{
    filePath: string;
    contentHash: string;
    gitBlobSha: string;
    byteSize: number;
  }>;
};

/** Fetches and verifies a pinned source without touching the database. */
export async function acquireSource(
  definition: AcquisitionSourceDefinition,
  fetcher: SourceFetcher,
): Promise<Acquired> {
  const commit = definition.pinnedCommit;
  const tree = await fetcher.tree(definition, commit);
  const byPath = new Map(tree.map((entry) => [entry.path, entry]));

  const licenseEntry = byPath.get(definition.licensePath);
  if (!licenseEntry) {
    throw new IngestionError(
      "license-missing",
      "License file is missing at the pinned commit",
    );
  }
  const licenseBytes = await fetcher.file(
    definition,
    commit,
    definition.licensePath,
    INGESTION_LIMITS.maxLicenseBytes,
  );
  verifyBlob(licenseBytes, licenseEntry.sha);
  const licenseSha256 = sha256Hex(licenseBytes);
  if (licenseSha256 !== definition.licenseSha256) {
    throw new IngestionError(
      "license-mismatch",
      "License text differs from the ledger",
    );
  }

  // The ledger requires a fresh license check on every sync. Upstream drift at
  // the default branch fails closed even though content stays pinned.
  const headCommit = await fetcher.headCommit(definition);
  if (headCommit && headCommit !== commit) {
    const headLicense = await fetcher.file(
      definition,
      headCommit,
      definition.licensePath,
      INGESTION_LIMITS.maxLicenseBytes,
    );
    if (sha256Hex(headLicense) !== definition.licenseSha256) {
      throw new IngestionError(
        "license-mismatch",
        "Upstream license changed since the ledger check",
      );
    }
  }

  const wanted = new Set(definition.fetchPaths);
  if (definition.fetchPattern) {
    for (const entry of tree) {
      if (definition.fetchPattern.test(entry.path)) wanted.add(entry.path);
    }
  }
  if (wanted.size > definition.maxFiles) {
    throw new IngestionError(
      "limit-exceeded",
      "Source has more files than its cap",
    );
  }
  const files = new Map<string, string>();
  const snapshots: Acquired["snapshots"] = [
    {
      filePath: definition.licensePath,
      contentHash: licenseSha256,
      gitBlobSha: licenseEntry.sha,
      byteSize: licenseBytes.byteLength,
    },
  ];
  for (const filePath of [...wanted].sort()) {
    const entry = byPath.get(filePath);
    if (!entry) {
      throw new IngestionError(
        "fetch-failed",
        "A pinned source file is missing from the tree",
      );
    }
    if (entry.size > INGESTION_LIMITS.maxFileBytes) {
      throw new IngestionError(
        "limit-exceeded",
        "Source file exceeds the size cap",
      );
    }
    const bytes = await fetcher.file(
      definition,
      commit,
      filePath,
      INGESTION_LIMITS.maxFileBytes,
    );
    verifyBlob(bytes, entry.sha);
    files.set(filePath, decodeUtf8(bytes));
    snapshots.push({
      filePath,
      contentHash: sha256Hex(bytes),
      gitBlobSha: entry.sha,
      byteSize: bytes.byteLength,
    });
  }
  const metadataPaths = definition.metadataPattern
    ? tree
        .filter((e) => definition.metadataPattern?.test(e.path))
        .map((e) => e.path)
    : [];
  if (metadataPaths.length > definition.maxFiles) {
    throw new IngestionError(
      "limit-exceeded",
      "Source has more files than its cap",
    );
  }
  return {
    commit,
    headCommit,
    licenseText: decodeUtf8(licenseBytes),
    licenseSha256,
    files,
    metadataPaths,
    snapshots,
  };
}

// ── Entity writes ───────────────────────────────────────────────────────

type WriteContext = {
  tx: Transaction;
  definition: IngestionSourceDefinition;
  commit: string;
  now: Date;
  entity: ReturnType<typeof buildAttribution>["entity"];
  reactivate: boolean;
};

type WriteResult =
  | { entityId: string; created: boolean }
  | { reject: RejectionReason };

async function occupiedSlugs(
  tx: Transaction,
  table: "listings" | "questions" | "roadmaps",
) {
  const source =
    table === "listings"
      ? listings
      : table === "questions"
        ? questions
        : roadmaps;
  const rows = await tx.select({ slug: source.slug }).from(source);
  return new Set(rows.map((r) => r.slug));
}

async function replaceListingJoins(
  tx: Transaction,
  listingId: string,
  record: IngestListing,
) {
  await tx
    .delete(listingCategories)
    .where(eq(listingCategories.listingId, listingId));
  await tx.delete(listingTags).where(eq(listingTags.listingId, listingId));
  await tx.delete(listingRoles).where(eq(listingRoles.listingId, listingId));
  await tx
    .delete(listingLanguages)
    .where(eq(listingLanguages.listingId, listingId));
  if (record.categories.length) {
    await tx
      .insert(listingCategories)
      .values(
        record.categories.map((categoryId) => ({ listingId, categoryId })),
      );
  }
  if (record.tags.length) {
    await tx
      .insert(listingTags)
      .values(record.tags.map((topicId) => ({ listingId, topicId })));
  }
  if (record.roles.length) {
    await tx
      .insert(listingRoles)
      .values(record.roles.map((roleId) => ({ listingId, roleId })));
  }
  if (record.languages.length) {
    await tx
      .insert(listingLanguages)
      .values(
        record.languages.map((languageId) => ({ listingId, languageId })),
      );
  }
}

async function writeListing(
  ctx: WriteContext,
  record: IngestListing,
  previousId: string | null,
  slugs: Set<string>,
): Promise<WriteResult> {
  const values = {
    title: record.title,
    description: record.description.slice(0, 2_000),
    url: record.url,
    type: record.type,
    sourceCommit: ctx.commit,
    lastSynced: ctx.now,
    attribution: ctx.entity,
  };
  const [existing] = previousId
    ? await ctx.tx
        .select({ id: listings.id, status: listings.status })
        .from(listings)
        .where(eq(listings.id, previousId))
        .for("update")
    : [];
  if (existing) {
    await ctx.tx
      .update(listings)
      .set({
        ...values,
        ...(ctx.reactivate ? { status: "pending" as const } : {}),
        version: sql`${listings.version} + 1`,
        updatedAt: ctx.now,
      })
      .where(eq(listings.id, existing.id));
    await replaceListingJoins(ctx.tx, existing.id, record);
    return { entityId: existing.id, created: false };
  }
  const slug = uniqueSlug(record.title, slugs);
  slugs.add(slug);
  const [created] = await ctx.tx
    .insert(listings)
    .values({
      ...values,
      slug,
      // Prompt 62 P1-23: repositories do not state a level, so a new record
      // is "unknown" until an editor sets one. Updates never touch it.
      difficulty: "unknown",
      priceModel: record.priceModel,
      sourceRepo: ctx.definition.id,
      license: ctx.definition.licenseId,
      contentMode: "derived",
      status: "pending",
    })
    .returning({ id: listings.id });
  const entityId = (created as NonNullable<typeof created>).id;
  await replaceListingJoins(ctx.tx, entityId, record);
  return { entityId, created: true };
}

async function writeQuestion(
  ctx: WriteContext,
  record: IngestQuestion,
  previousId: string | null,
  slugs: Set<string>,
): Promise<WriteResult> {
  const [duplicate] = await ctx.tx
    .select({ id: questions.id })
    .from(questions)
    .where(
      and(
        eq(questions.externalUrl, record.externalUrl),
        sql`${questions.sourceRepo} <> ${ctx.definition.id}`,
      ),
    )
    .limit(1);
  if (duplicate) return { reject: "duplicate-other-source" };
  const values = {
    title: record.title,
    body: null,
    topicId: record.topicId,
    patternId: record.patternId,
    difficulty: record.difficulty,
    externalUrl: record.externalUrl,
    source: ctx.definition.workTitle,
    sourceCommit: ctx.commit,
    lastSynced: ctx.now,
    attribution: ctx.entity,
    listMemberships: record.listMemberships,
  };
  const [existing] = previousId
    ? await ctx.tx
        .select({ id: questions.id, status: questions.status })
        .from(questions)
        .where(eq(questions.id, previousId))
        .for("update")
    : [];
  if (existing) {
    await ctx.tx
      .update(questions)
      .set({
        ...values,
        ...(ctx.reactivate && existing.status === "retired"
          ? { status: "pending" }
          : {}),
        version: sql`${questions.version} + 1`,
        updatedAt: ctx.now,
      })
      .where(eq(questions.id, existing.id));
    return { entityId: existing.id, created: false };
  }
  const slug = uniqueSlug(record.title, slugs);
  slugs.add(slug);
  const [created] = await ctx.tx
    .insert(questions)
    .values({
      ...values,
      slug,
      sourceRepo: ctx.definition.id,
      license: ctx.definition.licenseId,
      status: "pending",
    })
    .returning({ id: questions.id });
  return {
    entityId: (created as NonNullable<typeof created>).id,
    created: true,
  };
}

function flattenNodes(roadmapId: string, root: IngestRoadmapNode) {
  const rows: Array<typeof roadmapNodes.$inferInsert> = [];
  const visit = (
    node: IngestRoadmapNode,
    parentId: string | null,
    position: number,
  ) => {
    const id = stableUuid(roadmapId, node.key);
    rows.push({
      id,
      roadmapId,
      parentId,
      position,
      title: node.title,
      directAnswer: node.directAnswer,
    });
    node.children.forEach((child, index) => visit(child, id, index));
  };
  visit(root, null, 0);
  return rows;
}

async function writeRoadmap(
  ctx: WriteContext,
  record: IngestRoadmap,
  previousId: string | null,
  slugs: Set<string>,
): Promise<WriteResult> {
  const values = {
    title: record.title,
    description: record.description.slice(0, 4_000),
    roleId: record.roleId,
    topicId: record.topicId,
    sourceCommit: ctx.commit,
    lastSynced: ctx.now,
    attribution: ctx.entity,
  };
  const [existing] = previousId
    ? await ctx.tx
        .select({ id: roadmaps.id, status: roadmaps.status })
        .from(roadmaps)
        .where(eq(roadmaps.id, previousId))
        .for("update")
    : [];
  let roadmapId: string;
  let created = false;
  if (existing) {
    roadmapId = existing.id;
    await ctx.tx
      .update(roadmaps)
      .set({
        ...values,
        ...(ctx.reactivate && existing.status === "retired"
          ? { status: "pending" }
          : {}),
        updatedAt: ctx.now,
      })
      .where(eq(roadmaps.id, roadmapId));
    // Node IDs are deterministic, so member progress survives the rebuild.
    await ctx.tx
      .delete(roadmapNodes)
      .where(eq(roadmapNodes.roadmapId, roadmapId));
  } else {
    const slug = uniqueSlug(record.title, slugs);
    slugs.add(slug);
    const [row] = await ctx.tx
      .insert(roadmaps)
      .values({
        ...values,
        slug,
        origin: "derived",
        sourceRepo: ctx.definition.id,
        license: ctx.definition.licenseId,
        status: "pending",
      })
      .returning({ id: roadmaps.id });
    roadmapId = (row as NonNullable<typeof row>).id;
    created = true;
  }
  const rows = flattenNodes(roadmapId, record.root);
  for (let offset = 0; offset < rows.length; offset += 200) {
    await ctx.tx.insert(roadmapNodes).values(rows.slice(offset, offset + 200));
  }
  return { entityId: roadmapId, created };
}

async function retireEntity(
  tx: Transaction,
  entityType: string,
  entityId: string,
  now: Date,
) {
  if (entityType === "listing") {
    await tx
      .update(listings)
      .set({
        status: "retired",
        version: sql`${listings.version} + 1`,
        updatedAt: now,
      })
      .where(
        and(eq(listings.id, entityId), sql`${listings.status} <> 'retired'`),
      );
  } else if (entityType === "question") {
    await tx
      .update(questions)
      .set({
        status: "retired",
        version: sql`${questions.version} + 1`,
        updatedAt: now,
      })
      .where(
        and(eq(questions.id, entityId), sql`${questions.status} <> 'retired'`),
      );
  } else {
    await tx
      .update(roadmaps)
      .set({ status: "retired", updatedAt: now })
      .where(
        and(eq(roadmaps.id, entityId), sql`${roadmaps.status} <> 'retired'`),
      );
  }
}

type RegistryIds = {
  categories: Set<string>;
  topics: Set<string>;
  roles: Set<string>;
  languages: Set<string>;
  difficulty: Set<string>;
  patterns: Set<string>;
};

async function loadRegistryIds(tx: Transaction): Promise<RegistryIds> {
  const toSet = (rows: Array<{ id: string }>) =>
    new Set(rows.map((row) => row.id));
  return {
    categories: toSet(await tx.select({ id: categories.id }).from(categories)),
    topics: toSet(await tx.select({ id: topics.id }).from(topics)),
    roles: toSet(await tx.select({ id: roles.id }).from(roles)),
    languages: toSet(await tx.select({ id: languages.id }).from(languages)),
    difficulty: toSet(
      await tx.select({ id: difficultyLevels.id }).from(difficultyLevels),
    ),
    patterns: toSet(
      await tx.select({ id: questionPatterns.id }).from(questionPatterns),
    ),
  };
}

function registryValuesKnown(record: IngestRecord, ids: RegistryIds): boolean {
  if (record.kind === "listing") {
    return (
      ids.difficulty.has("unknown") &&
      record.categories.every((v) => ids.categories.has(v)) &&
      record.tags.every((v) => ids.topics.has(v)) &&
      record.roles.every((v) => ids.roles.has(v)) &&
      record.languages.every((v) => ids.languages.has(v))
    );
  }
  if (record.kind === "question") {
    return (
      ids.topics.has(record.topicId) &&
      ids.patterns.has(record.patternId) &&
      ids.difficulty.has(record.difficulty)
    );
  }
  return (
    ids.roles.has(record.roleId) &&
    (record.topicId === null || ids.topics.has(record.topicId))
  );
}

function recordUrls(record: IngestRecord): string[] {
  if (record.kind === "listing") return [record.url];
  if (record.kind === "question") return [record.externalUrl];
  return [];
}

async function writeSnapshot(
  tx: Transaction,
  definition: IngestionSourceDefinition,
  runId: string,
  acquired: Acquired,
) {
  await tx
    .insert(sourceLicenseSnapshots)
    .values({
      sourceRepo: definition.id,
      commit: acquired.commit,
      licensePath: definition.licensePath,
      sha256: acquired.licenseSha256,
      licenseText: acquired.licenseText,
    })
    .onConflictDoNothing();
  const [license] = await tx
    .select({ sha256: sourceLicenseSnapshots.sha256 })
    .from(sourceLicenseSnapshots)
    .where(
      and(
        eq(sourceLicenseSnapshots.sourceRepo, definition.id),
        eq(sourceLicenseSnapshots.commit, acquired.commit),
      ),
    );
  if (license?.sha256 !== acquired.licenseSha256) {
    throw new IngestionError(
      "license-mismatch",
      "Stored license snapshot differs",
    );
  }
  const existing = await tx
    .select({
      filePath: sourceSnapshots.filePath,
      contentHash: sourceSnapshots.contentHash,
    })
    .from(sourceSnapshots)
    .where(
      and(
        eq(sourceSnapshots.sourceRepo, definition.id),
        eq(sourceSnapshots.commit, acquired.commit),
      ),
    );
  const known = new Map(existing.map((row) => [row.filePath, row.contentHash]));
  const fresh = [];
  for (const snapshot of acquired.snapshots) {
    const prior = known.get(snapshot.filePath);
    if (prior && prior !== snapshot.contentHash) {
      throw new IngestionError(
        "hash-mismatch",
        "Content differs from an earlier snapshot of the same commit",
      );
    }
    if (!prior)
      fresh.push({
        ...snapshot,
        sourceRepo: definition.id,
        commit: acquired.commit,
        runId,
      });
  }
  if (fresh.length) await tx.insert(sourceSnapshots).values(fresh);
}

async function writeSource(
  tx: Transaction,
  definition: IngestionSourceDefinition,
  runId: string,
  acquired: Acquired,
  parsed: ReturnType<typeof parseSource>,
  now: Date,
  reviewedHashes?: ReadonlyMap<string, string>,
) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`prepkit-ingestion:${definition.id}`}))`,
  );
  const [registry] = await tx
    .select({
      id: sourceRepositories.id,
      repositoryUrl: sourceRepositories.repositoryUrl,
      licenseId: sourceRepositories.licenseId,
      classification: sourceRepositories.classification,
    })
    .from(sourceRepositories)
    .where(eq(sourceRepositories.id, definition.id))
    .for("share");
  assertSourceIngestible(definition, registry);
  const registeredSource = registry as NonNullable<typeof registry>;
  const [license] = await tx
    .select({
      displayName: licenses.displayName,
      licenseUrl: licenses.licenseUrl,
    })
    .from(licenses)
    .where(eq(licenses.id, definition.licenseId))
    .for("share");
  // Registry/source FKs and the service-layer registry match above guarantee
  // this row for a claimed run.
  const licenseText = requiredLicenseText(definition, acquired.licenseText);
  const registeredLicense = license as NonNullable<typeof license>;

  await writeSnapshot(tx, definition, runId, acquired);

  const ids = await loadRegistryIds(tx);
  const prior = await tx
    .select()
    .from(derivedRecords)
    .where(eq(derivedRecords.sourceRepo, definition.id));
  const priorByKey = new Map(prior.map((row) => [row.sourceKey, row]));
  const slugs = {
    listing: await occupiedSlugs(tx, "listings"),
    question: await occupiedSlugs(tx, "questions"),
    roadmap: await occupiedSlugs(tx, "roadmaps"),
  };
  const counts = emptyCounts();
  const rejections: Record<string, number> = {};
  const reject = (reason: RejectionReason) => {
    counts.rejected += 1;
    rejections[reason] = (rejections[reason] ?? 0) + 1;
  };
  for (const rejection of parsed.rejections) reject(rejection.reason);

  const seen = new Set<string>();
  for (const record of parsed.records) {
    if (!registryValuesKnown(record, ids)) {
      reject("unknown-registry-value");
      continue;
    }
    assertDerivedWriteAllowed(
      registeredSource.classification,
      definition.section,
      recordUrls(record),
    );
    const contentHash = hashRecord(record);
    const previous = priorByKey.get(record.key) ?? null;
    // Catalog review may stage new rows, but unreviewed enrichments must not
    // replace existing published content or its provenance/associations.
    if (
      previous &&
      reviewedHashes &&
      reviewedHashes.get(record.key) !== contentHash
    ) {
      counts.unchanged += 1;
      seen.add(record.key);
      continue;
    }

    if (
      previous &&
      previous.state === "active" &&
      previous.contentHash === contentHash &&
      previous.sourceCommit === acquired.commit
    ) {
      counts.unchanged += 1;
      seen.add(record.key);
      continue;
    }
    const sourceUrl = sourceFileUrl(
      definition,
      acquired.commit,
      record.sourcePath,
    );
    const { payload, entity } = buildAttribution(definition, {
      commit: acquired.commit,
      sourcePath: record.sourcePath,
      sourceUrl,
      contentHash,
      licenseName: registeredLicense.displayName,
      licenseUrl: registeredLicense.licenseUrl,
      licenseText,
      licenseSha256: acquired.licenseSha256,
    });
    const ctx: WriteContext = {
      tx,
      definition,
      commit: acquired.commit,
      now,
      entity,
      reactivate: previous?.state !== "active",
    };
    const previousId = previous?.entityId ?? null;
    const result =
      record.kind === "listing"
        ? await writeListing(ctx, record, previousId, slugs.listing)
        : record.kind === "question"
          ? await writeQuestion(ctx, record, previousId, slugs.question)
          : await writeRoadmap(ctx, record, previousId, slugs.roadmap);
    if ("reject" in result) {
      reject(result.reject);
      continue;
    }
    seen.add(record.key);
    const provenance = {
      entityType: record.kind,
      entityId: result.entityId,
      sourceCommit: acquired.commit,
      sourcePath: record.sourcePath,
      license: definition.licenseId,
      lastSynced: now,
      contentHash,
      section: definition.section,
      state: "active",
      attribution: payload,
      lastRunId: runId,
      updatedAt: now,
    };
    if (previous) {
      await tx
        .update(derivedRecords)
        .set(provenance)
        .where(eq(derivedRecords.id, previous.id));
    } else {
      await tx.insert(derivedRecords).values({
        ...provenance,
        sourceRepo: definition.id,
        sourceKey: record.key,
      });
    }
    if (result.created) counts.inserted += 1;
    else counts.updated += 1;
  }

  for (const row of prior) {
    // OD-3X-01 discovery publications belong to the add-only acquisition
    // adapter. Ordinary source parsers do not enumerate or retire that namespace.
    if (row.sourceKey.startsWith("discovery:")) continue;
    if (row.state !== "active" || seen.has(row.sourceKey)) continue;
    await retireEntity(tx, row.entityType, row.entityId, now);
    await tx
      .update(derivedRecords)
      .set({ state: "removed", lastRunId: runId, updatedAt: now })
      .where(eq(derivedRecords.id, row.id));
    counts.retired += 1;
  }
  return {
    counts,
    rejections,
    classification: registeredSource.classification,
  };
}

// ── Run lifecycle ───────────────────────────────────────────────────────

async function claimRun(
  database: DB,
  definition: IngestionSourceDefinition,
  input: { trigger: SyncTrigger; attempt: number; runId?: string; now: Date },
) {
  if (input.runId) {
    const [row] = await database
      .update(ingestionRuns)
      .set({ status: "running", startedAt: input.now })
      .where(
        and(
          eq(ingestionRuns.id, input.runId),
          eq(ingestionRuns.status, "queued"),
        ),
      )
      .returning();
    if (!row)
      throw new IngestionError(
        "run-conflict",
        "Queued run is no longer claimable",
      );
    return row;
  }
  try {
    const [row] = await database
      .insert(ingestionRuns)
      .values({
        sourceRepo: definition.id,
        trigger: input.trigger,
        status: "running",
        attempt: input.attempt,
        pinnedCommit: definition.pinnedCommit,
        startedAt: input.now,
      })
      .returning();
    return row as NonNullable<typeof row>;
  } catch {
    throw new IngestionError(
      "run-conflict",
      "Another run for this source is queued or running",
    );
  }
}

async function quarantine(
  database: DB,
  definition: IngestionSourceDefinition,
  runId: string,
  code: IngestionErrorCode,
  summary: string,
  now: Date,
) {
  return database.transaction(async (tx) => {
    const active = await tx
      .select()
      .from(derivedRecords)
      .where(
        and(
          eq(derivedRecords.sourceRepo, definition.id),
          eq(derivedRecords.state, "active"),
        ),
      );
    for (const row of active) {
      await retireEntity(tx, row.entityType, row.entityId, now);
    }
    if (active.length) {
      await tx
        .update(derivedRecords)
        .set({ state: "quarantined", lastRunId: runId, updatedAt: now })
        .where(
          inArray(
            derivedRecords.id,
            active.map((row) => row.id),
          ),
        );
    }
    await tx
      .update(ingestionRuns)
      .set({
        status: "quarantined",
        finishedAt: now,
        retiredCount: active.length,
        errorCode: code,
        errorSummary: summary,
      })
      .where(eq(ingestionRuns.id, runId));
    await audit(tx, {
      sourceRepo: definition.id,
      runId,
      actorKind: "system",
      action: "sync_quarantined",
      requestedCommit: definition.pinnedCommit,
      priorLicenseSha256: definition.licenseSha256,
      counts: { retired: active.length },
      reason: `${code}: ${summary}`.slice(0, 500),
    });
    return active.length;
  });
}

/**
 * Runs one source end to end. Acquisition happens before the database
 * transaction; every derived write, snapshot, and the run's success record
 * commit together, so public reads see the previous state or the complete
 * new state and never a partial sync.
 */
export async function runSourceSync(
  database: DB,
  input: {
    sourceId: IngestionSourceId;
    trigger: SyncTrigger;
    fetcher: SourceFetcher;
    attempt?: number;
    runId?: string;
    now?: () => Date;
    reviewedHashes?: ReadonlyMap<string, string>;
  },
): Promise<SyncOutcome> {
  const definition = INGESTION_SOURCES[input.sourceId];
  const clock = input.now ?? (() => new Date());
  const run = await claimRun(database, definition, {
    trigger: input.trigger,
    attempt: input.attempt ?? 1,
    runId: input.runId,
    now: clock(),
  });
  await audit(database, {
    sourceRepo: definition.id,
    runId: run.id,
    actorKind: "system",
    action: "sync_started",
    requestedCommit: definition.pinnedCommit,
  });
  try {
    assertSourceIngestible(
      definition,
      await loadRegistry(database, definition.id),
    );
    const acquired = await acquireSource(definition, input.fetcher);
    const parsed = parseSource(definition.id, {
      commit: acquired.commit,
      files: acquired.files,
      metadataPaths: acquired.metadataPaths,
    });
    const now = clock();
    const result = await database.transaction(async (tx) => {
      const written = await writeSource(
        tx,
        definition,
        run.id,
        acquired,
        parsed,
        now,
        input.reviewedHashes,
      );
      await tx
        .update(ingestionRuns)
        .set({
          status: "succeeded",
          finishedAt: now,
          upstreamHeadCommit: acquired.headCommit,
          licenseSha256: acquired.licenseSha256,
          insertedCount: written.counts.inserted,
          updatedCount: written.counts.updated,
          unchangedCount: written.counts.unchanged,
          rejectedCount: written.counts.rejected,
          retiredCount: written.counts.retired,
          rejectionSummary: written.rejections,
        })
        .where(eq(ingestionRuns.id, run.id));
      await audit(tx, {
        sourceRepo: definition.id,
        runId: run.id,
        actorKind: "system",
        action: "sync_succeeded",
        requestedCommit: definition.pinnedCommit,
        resolvedCommit: acquired.commit,
        priorLicenseSha256: definition.licenseSha256,
        newLicenseSha256: acquired.licenseSha256,
        classification: written.classification,
        counts: { ...written.counts },
      });
      return written;
    });
    return {
      runId: run.id,
      sourceId: definition.id,
      status: "succeeded",
      counts: result.counts,
      rejections: result.rejections,
      errorCode: null,
    };
  } catch (error) {
    const code: IngestionErrorCode =
      error instanceof IngestionError ? error.code : "write-failed";
    const summary = sanitizeErrorSummary(
      error instanceof Error ? error.message : "Unknown ingestion failure",
    );
    const finishedAt = clock();
    if (QUARANTINE_ERROR_CODES.includes(code)) {
      const retired = await quarantine(
        database,
        definition,
        run.id,
        code,
        summary,
        finishedAt,
      );
      return {
        runId: run.id,
        sourceId: definition.id,
        status: "quarantined",
        counts: { ...emptyCounts(), retired },
        rejections: {},
        errorCode: code,
      };
    }
    await database
      .update(ingestionRuns)
      .set({
        status: "failed",
        finishedAt,
        errorCode: code,
        errorSummary: summary,
      })
      .where(eq(ingestionRuns.id, run.id));
    await audit(database, {
      sourceRepo: definition.id,
      runId: run.id,
      actorKind: "system",
      action: "sync_failed",
      requestedCommit: definition.pinnedCommit,
      reason: `${code}: ${summary}`.slice(0, 500),
    });
    return {
      runId: run.id,
      sourceId: definition.id,
      status: "failed",
      counts: emptyCounts(),
      rejections: {},
      errorCode: code,
    };
  }
}

async function deadLetter(
  database: DB,
  outcome: SyncOutcome,
  attempts: number,
) {
  const [run] = await database
    .select({ errorSummary: ingestionRuns.errorSummary })
    .from(ingestionRuns)
    .where(eq(ingestionRuns.id, outcome.runId));
  // Only failed or quarantined outcomes reach this helper; both persist the
  // run and its sanitized error before dead-lettering.
  const errorCode = outcome.errorCode as IngestionErrorCode;
  const errorSummary = (run as NonNullable<typeof run>).errorSummary as string;
  await database.transaction(async (tx) => {
    await tx
      .insert(ingestionDeadLetters)
      .values({
        sourceRepo: outcome.sourceId,
        lastRunId: outcome.runId,
        failedAttempts: attempts,
        errorCode,
        errorSummary,
      })
      .onConflictDoUpdate({
        target: ingestionDeadLetters.sourceRepo,
        targetWhere: sql`${ingestionDeadLetters.resolvedAt} is null`,
        set: {
          lastRunId: outcome.runId,
          failedAttempts: sql`${ingestionDeadLetters.failedAttempts} + ${attempts}`,
          errorCode,
          errorSummary,
        },
      });
    await audit(tx, {
      sourceRepo: outcome.sourceId,
      runId: outcome.runId,
      actorKind: "system",
      action: "dead_lettered",
      counts: { attempts },
      reason: `${errorCode}: ${errorSummary}`.slice(0, 500),
    });
  });
}

export type IngestionJob = {
  sourceId: IngestionSourceId;
  trigger: SyncTrigger;
  runId?: string;
  attempt: number;
};

/**
 * Runs sources one at a time through the shared queue helper. Retryable
 * failures (network, hash, transient write) back off exponentially and create
 * a new run row per attempt. A source that fails `maxAttempts` times, or fails
 * with a non-retryable or quarantine error, gets an open dead-letter record.
 */
export async function runIngestionJobs(
  database: DB,
  jobs: IngestionJob[],
  options: {
    fetcher: SourceFetcher;
    maxAttempts?: number;
    backoffMs?: number;
    now?: () => Date;
    reviewedHashesBySource?: ReadonlyMap<
      IngestionSourceId,
      ReadonlyMap<string, string>
    >;
  },
): Promise<SyncOutcome[]> {
  const maxAttempts = options.maxAttempts ?? INGESTION_MAX_ATTEMPTS;
  const queue = createInMemoryQueue<IngestionJob>(1);
  const outcomes: SyncOutcome[] = [];
  for (const job of jobs) {
    await queue.enqueue(job, {
      attempts: maxAttempts,
      backoffMs: options.backoffMs ?? INGESTION_BACKOFF_MS,
    });
  }
  await queue.process(async ({ data }) => {
    let outcome: SyncOutcome;
    try {
      outcome = await runSourceSync(database, {
        sourceId: data.sourceId,
        trigger: data.trigger,
        runId: data.runId,
        attempt: data.attempt,
        fetcher: options.fetcher,
        now: options.now,
        reviewedHashes: options.reviewedHashesBySource?.get(data.sourceId),
      });
    } catch {
      // `runSourceSync` contains all post-claim failures in its outcome. The
      // only rejected promise here is a claim conflict.
      return null;
    }
    outcomes.push(outcome);
    if (outcome.status === "succeeded") return outcome;
    const retryable =
      outcome.status === "failed" &&
      outcome.errorCode !== null &&
      !NON_RETRYABLE_ERROR_CODES.includes(outcome.errorCode);
    if (retryable && data.attempt < maxAttempts) {
      data.attempt += 1;
      data.trigger = "retry";
      data.runId = undefined;
      throw new Error("retry");
    }
    await deadLetter(database, outcome, data.attempt);
    return outcome;
  });
  return outcomes;
}

/** Runs still `running` after this long are treated as crashed. */
export const INGESTION_ABANDONED_AFTER_MS = 2 * 3_600_000;

/**
 * Recovery for a job that died mid-run (runner cancelled, host restart).
 * Its transaction never committed, so only the run row needs closing; this
 * also releases the one-active-run-per-source lock.
 */
export async function recoverAbandonedRuns(
  database: DB,
  now: Date = new Date(),
) {
  const cutoff = new Date(now.getTime() - INGESTION_ABANDONED_AFTER_MS);
  const rows = await database
    .update(ingestionRuns)
    .set({
      status: "failed",
      finishedAt: now,
      errorCode: "write-failed",
      errorSummary:
        "Run abandoned before completion; no changes were committed.",
    })
    .where(
      and(
        eq(ingestionRuns.status, "running"),
        eq(ingestionRuns.source, "repository"),
        lt(ingestionRuns.startedAt, cutoff),
      ),
    )
    .returning({ id: ingestionRuns.id, sourceRepo: ingestionRuns.sourceRepo });
  for (const row of rows) {
    await audit(database, {
      sourceRepo: row.sourceRepo as string,
      runId: row.id,
      actorKind: "system",
      action: "sync_failed",
      reason: "Run abandoned before completion; no changes were committed.",
    });
  }
  return rows.length;
}

/** Claims queued manual runs (oldest first) and executes them. */
export async function processQueuedRuns(
  database: DB,
  options: {
    fetcher: SourceFetcher;
    maxAttempts?: number;
    backoffMs?: number;
    limit?: number;
    reviewedHashesBySource?: ReadonlyMap<
      IngestionSourceId,
      ReadonlyMap<string, string>
    >;
  },
) {
  const queued = await database
    .select({ id: ingestionRuns.id, sourceRepo: ingestionRuns.sourceRepo })
    .from(ingestionRuns)
    .where(eq(ingestionRuns.status, "queued"))
    .orderBy(ingestionRuns.createdAt)
    .limit(options.limit ?? INGESTION_SOURCE_IDS.length);
  const jobs = queued
    .filter(
      (row) => row.sourceRepo !== null && isIngestionSourceId(row.sourceRepo),
    )
    .map((row) => ({
      sourceId: row.sourceRepo as IngestionSourceId,
      trigger: "manual" as const,
      runId: row.id,
      attempt: 1,
    }));
  return runIngestionJobs(database, jobs, options);
}

// ── Admin operations and health ─────────────────────────────────────────

/** Re-reads the actor's PrepKit role; a missing row means `user`. */
async function requireAdmin(database: DB, actorUserId: string) {
  const [row] = await database
    .select({ role: memberRoles.role })
    .from(memberRoles)
    .where(eq(memberRoles.userId, actorUserId))
    .limit(1);
  if (row?.role !== "admin") {
    throw new IngestionServiceError("FORBIDDEN", "Admin role required");
  }
}

/**
 * Records an audited, idempotent manual sync request. The web runtime never
 * fetches repository content; the scheduled CLI job claims queued runs.
 */
export async function requestManualSync(
  database: DB,
  input: {
    actorUserId: string;
    sourceId: string;
    idempotencyKey: string;
    reason: string;
  },
) {
  await requireAdmin(database, input.actorUserId);
  if (!isIngestionSourceId(input.sourceId)) {
    throw new IngestionServiceError(
      "BAD_REQUEST",
      "Unknown or non-ingestible source",
    );
  }
  const definition = INGESTION_SOURCES[input.sourceId];
  const [prior] = await database
    .select()
    .from(ingestionRuns)
    .where(
      and(
        eq(ingestionRuns.requestedBy, input.actorUserId),
        eq(ingestionRuns.idempotencyKey, input.idempotencyKey),
      ),
    );
  if (prior) {
    if (
      prior.sourceRepo !== definition.id ||
      prior.requestReason !== input.reason
    ) {
      throw new IngestionServiceError(
        "CONFLICT",
        "Idempotency key reused with different input",
      );
    }
    return { runId: prior.id, status: prior.status, replayed: true };
  }
  try {
    return await database.transaction(async (tx) => {
      const [run] = await tx
        .insert(ingestionRuns)
        .values({
          sourceRepo: definition.id,
          trigger: "manual",
          status: "queued",
          pinnedCommit: definition.pinnedCommit,
          requestedBy: input.actorUserId,
          idempotencyKey: input.idempotencyKey,
          requestReason: input.reason,
        })
        .returning({ id: ingestionRuns.id, status: ingestionRuns.status });
      await audit(tx, {
        sourceRepo: definition.id,
        runId: (run as NonNullable<typeof run>).id,
        actorUserId: input.actorUserId,
        actorKind: "admin",
        action: "sync_requested",
        requestedCommit: definition.pinnedCommit,
        reason: input.reason,
      });
      const createdRun = run as NonNullable<typeof run>;
      return {
        runId: createdRun.id,
        status: createdRun.status,
        replayed: false,
      };
    });
  } catch {
    throw new IngestionServiceError(
      "CONFLICT",
      "A sync for this source is already queued or running",
    );
  }
}

export async function resolveDeadLetter(
  database: DB,
  input: { actorUserId: string; deadLetterId: string; note: string },
) {
  await requireAdmin(database, input.actorUserId);
  return database.transaction(async (tx) => {
    const [row] = await tx
      .update(ingestionDeadLetters)
      .set({
        resolvedAt: new Date(),
        resolvedBy: input.actorUserId,
        resolutionNote: input.note,
      })
      .where(
        and(
          eq(ingestionDeadLetters.id, input.deadLetterId),
          sql`${ingestionDeadLetters.resolvedAt} is null`,
        ),
      )
      .returning();
    if (!row)
      throw new IngestionServiceError(
        "NOT_FOUND",
        "Open dead letter not found",
      );
    await audit(tx, {
      sourceRepo: row.sourceRepo,
      runId: row.lastRunId,
      actorUserId: input.actorUserId,
      actorKind: "admin",
      action: "dead_letter_resolved",
      reason: input.note,
    });
    return { id: row.id, sourceId: row.sourceRepo };
  });
}

export type SourceHealth = {
  sourceId: IngestionSourceId;
  pinnedCommit: string;
  section: "directory" | "share-alike";
  lastRun: {
    id: string;
    status: string;
    trigger: string;
    attempt: number;
    sourceCommit: string | null;
    startedAt: Date | null;
    finishedAt: Date | null;
    errorCode: string | null;
    insertedCount: number;
    updatedCount: number;
    unchangedCount: number;
    rejectedCount: number;
    retiredCount: number;
  } | null;
  /** Failed or quarantined runs among the source's most recent 20. */
  recentFailures: number;
  lastSuccessAt: Date | null;
  stale: boolean;
  lastRejectedCount: number;
  lastRejections: Record<string, number>;
  activeRecords: number;
  openDeadLetter: {
    id: string;
    failedAttempts: number;
    errorCode: string;
    createdAt: Date;
  } | null;
};

/** Admin-console health read: one row per ingestible source. */
export async function ingestionHealth(
  database: DB,
  now: Date = new Date(),
): Promise<SourceHealth[]> {
  const runs = await database
    .select()
    .from(ingestionRuns)
    .orderBy(desc(ingestionRuns.createdAt))
    .limit(500);
  const letters = await database
    .select()
    .from(ingestionDeadLetters)
    .where(sql`${ingestionDeadLetters.resolvedAt} is null`);
  const active = await database
    .select({
      sourceRepo: derivedRecords.sourceRepo,
      count: sql<number>`count(*)::int`,
    })
    .from(derivedRecords)
    .where(eq(derivedRecords.state, "active"))
    .groupBy(derivedRecords.sourceRepo);
  return INGESTION_SOURCE_IDS.map((sourceId) => {
    const definition = INGESTION_SOURCES[sourceId];
    const sourceRuns = runs.filter((run) => run.sourceRepo === sourceId);
    const last = sourceRuns[0] ?? null;
    const lastFinished = sourceRuns.find((run) => run.finishedAt) ?? null;
    const success =
      sourceRuns.find((run) => run.status === "succeeded") ?? null;
    const letter = letters.find((row) => row.sourceRepo === sourceId) ?? null;
    return {
      sourceId,
      pinnedCommit: definition.pinnedCommit,
      section: definition.section,
      lastRun: last
        ? {
            id: last.id,
            status: last.status,
            trigger: last.trigger,
            attempt: last.attempt,
            sourceCommit: last.pinnedCommit,
            startedAt: last.startedAt,
            finishedAt: last.finishedAt,
            errorCode: last.errorCode,
            insertedCount: last.insertedCount,
            updatedCount: last.updatedCount,
            unchangedCount: last.unchangedCount,
            rejectedCount: last.rejectedCount,
            retiredCount: last.retiredCount,
          }
        : null,
      recentFailures: sourceRuns
        .slice(0, 20)
        .filter((run) => ["failed", "quarantined"].includes(run.status)).length,
      lastSuccessAt: success?.finishedAt ?? null,
      stale: isIngestionStale(success?.finishedAt ?? null, now),
      lastRejectedCount: lastFinished?.rejectedCount ?? 0,
      lastRejections: lastFinished?.rejectionSummary ?? {},
      activeRecords:
        active.find((row) => row.sourceRepo === sourceId)?.count ?? 0,
      openDeadLetter: letter
        ? {
            id: letter.id,
            failedAttempts: letter.failedAttempts,
            errorCode: letter.errorCode,
            createdAt: letter.createdAt,
          }
        : null,
    };
  });
}

/** Takedown/correction helper: every derived record for a repository commit. */
export async function derivedRecordsForCommit(
  database: DB,
  sourceId: string,
  commit?: string,
) {
  const records = await database
    .select({
      entityType: derivedRecords.entityType,
      entityId: derivedRecords.entityId,
      sourceCommit: derivedRecords.sourceCommit,
      sourcePath: derivedRecords.sourcePath,
      state: derivedRecords.state,
    })
    .from(derivedRecords)
    .where(
      commit
        ? and(
            eq(derivedRecords.sourceRepo, sourceId),
            eq(derivedRecords.sourceCommit, commit),
          )
        : eq(derivedRecords.sourceRepo, sourceId),
    );
  // Prompt 61 (P1.5): reviewed seed roadmaps derived from a pinned file carry
  // their provenance on the roadmap row, not in an ingestion derived record.
  const seeded = await database.execute<{
    entityType: string;
    entityId: string;
    sourceCommit: string;
    sourcePath: string;
    state: string;
  }>(sql`
    select 'roadmap' as "entityType", r.id as "entityId",
           r.source_commit as "sourceCommit",
           regexp_replace(r.attribution->>'sourceUrl', '^.*/blob/[a-f0-9]{40}/', '') as "sourcePath",
           case when r.status = 'retired' then 'removed' else 'active' end as state
    from prepkit_roadmaps r
    where r.origin = 'derived' and r.source_repo = ${sourceId}
      and (${commit ?? null}::text is null or r.source_commit = ${commit ?? null})
      and not exists (
        select 1 from prepkit_derived_records d
        where d.entity_type = 'roadmap' and d.entity_id = r.id
      )
    order by r.id
  `);
  return [...records, ...Array.from(seeded)];
}
