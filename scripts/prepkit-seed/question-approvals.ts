import { readFile } from "node:fs/promises";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import {
  editorialMutation,
  questionData,
} from "../../src/lib/prepkit/companies";
import {
  INGESTION_SOURCES,
  type IngestQuestion,
  type IngestionSourceId,
  hashRecord,
  isPermanentlyLinkOnly,
  sourceFileUrl,
} from "../../src/lib/prepkit/ingestion";
import { parseSource } from "../../src/lib/prepkit/ingestion-parsers";
import { validateRoadmapSeed } from "../../src/lib/prepkit/roadmap-seed";
import type { DB } from "../../src/server/db/client";
import * as schema from "../../src/server/db/schema";
import { writeEditorial } from "../../src/server/prepkit/company-questions";
import { acquireSource } from "../../src/server/prepkit/ingestion";
import { createRecordedFetcher } from "../../src/server/prepkit/ingestion-fetch";
import { catalogReview } from "./repository-catalog";
import { verifyDerivedProvenance } from "./roadmaps";

/**
 * Prompt 61 (owner decision D2, 2026-10-02): approve a named, reviewed set of
 * repository questions through the audited editorial service
 * (`writeEditorial`, the audited editorial path), not by editing rows.
 *
 * The catalog import publishes a question only with healthy HEAD evidence for
 * its destination. leetcode.com answers that check with HTTP 403, so the
 * manifest entries stay pending; this command does not touch the manifest or
 * its link gate. Before any write it re-verifies, per question: the pinned
 * recording (blob and license hashes, exact collection), the manifest
 * identity (source key, content hash, title, URL), the ledger field
 * allowlist (title, topic/pattern, difficulty, outbound LeetCode URL, no
 * body), the active derived record and full provenance/attribution. Any
 * problem aborts the run before a write. Everything runs in one transaction;
 * `dryRun` rolls it back after the report is built.
 */
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const entry = z
  .object({
    sourceKey: z.string().min(1).max(240),
    contentHash: z.string().regex(/^[a-f0-9]{64}$/),
    title: z.string().min(1).max(240),
    url: z.string().url(),
    topicId: z.string().min(1).max(80),
    patternId: z.string().min(1).max(80),
    difficulty: z.enum(["easy", "medium", "hard"]),
  })
  .strict();
const decision = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{3,60}$/),
    decidedBy: z.literal("owner"),
    decidedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reference: z.string().min(10).max(300),
    statement: z.string().min(10).max(1000),
    sourceId: z.literal("tech-interview-handbook"),
    sourceCommit: sha,
    sourcePath: z.string().min(1).max(300),
    listMembership: z.literal("grind_75"),
    roadmapSlug: z.string().min(1).max(80),
    allowedFields: z.array(z.string()).min(1).max(10),
    linkEvidence: z.string().min(10).max(1000),
    entries: z.array(entry).min(1).max(500),
  })
  .strict();
export const questionApprovalFile = z
  .object({ version: z.literal(1), decisions: z.array(decision).min(1) })
  .strict();
export type QuestionApprovalDecision = z.infer<typeof decision>;

/** The ledger allows exactly these question fields from the repository. */
const LEDGER_FIELDS = [
  "difficulty",
  "externalUrl",
  "patternId",
  "title",
  "topicId",
];
const LEETCODE = /^https:\/\/leetcode\.com\/problems\/([a-z0-9-]+)\/$/;

export type QuestionApprovalOutcome = {
  sourceKey: string;
  slug: string | null;
  questionId: string | null;
  outcome:
    | "approved"
    | "already-approved"
    | "duplicate-reference-approved"
    | "refused";
  problems: string[];
};

export class QuestionApprovalError extends Error {
  constructor(
    readonly code: string,
    readonly report?: unknown,
  ) {
    super(code);
  }
}

/** Offline checks against the pinned recording and the review manifest. */
export async function verifyApprovalSource(
  raw: unknown,
  decisionId: string,
  options: {
    manifest: unknown;
    roadmapDefinitions: unknown;
    recordings: string;
  },
) {
  const file = questionApprovalFile.parse(raw);
  const selected = file.decisions.find((d) => d.id === decisionId);
  if (!selected) throw new QuestionApprovalError("approval-decision-missing");
  const source = INGESTION_SOURCES[selected.sourceId as IngestionSourceId];
  if (
    !source ||
    source.pinnedCommit !== selected.sourceCommit ||
    source.licenseId !== "mit" ||
    source.classification !== "EMBED_WITH_ATTRIBUTION" ||
    isPermanentlyLinkOnly({ sourceId: source.id }) ||
    source.fetchPaths[0] !== selected.sourcePath ||
    JSON.stringify([...selected.allowedFields].sort()) !==
      JSON.stringify(LEDGER_FIELDS)
  )
    throw new QuestionApprovalError("approval-source-mismatch");
  // The approved set must be exactly the roadmap's pinned collection.
  const roadmap = validateRoadmapSeed(options.roadmapDefinitions).roadmaps.find(
    (r) => r.slug === selected.roadmapSlug,
  );
  if (
    !roadmap?.provenance ||
    roadmap.provenance.sourceId !== selected.sourceId ||
    roadmap.provenance.sourceCommit !== selected.sourceCommit ||
    roadmap.provenance.sourcePath !== selected.sourcePath ||
    roadmap.provenance.collection.listMembership !== selected.listMembership
  )
    throw new QuestionApprovalError("approval-roadmap-mismatch");
  const evidence = await verifyDerivedProvenance(roadmap, options.recordings);
  const keys = selected.entries.map((e) => e.sourceKey);
  if (
    new Set(keys).size !== keys.length ||
    JSON.stringify([...keys].sort()) !==
      JSON.stringify(
        [...new Set(evidence.questionSlugs)].map((s) => `grind75:${s}`).sort(),
      )
  )
    throw new QuestionApprovalError("approval-collection-mismatch");
  // Re-parse the hash-verified recording with the production parser.
  const acquired = await acquireSource(
    source,
    createRecordedFetcher(options.recordings),
  );
  const parsed = new Map(
    parseSource(source.id, acquired)
      .records.filter((r): r is IngestQuestion => r.kind === "question")
      .map((r) => [r.key, r]),
  );
  const manifest = new Map(
    catalogReview
      .parse(options.manifest)
      .entries.filter((e) => e.sourceId === selected.sourceId)
      .map((e) => [e.sourceKey, e]),
  );
  const problems = new Map<string, string[]>();
  for (const item of selected.entries) {
    const issues: string[] = [];
    const record = parsed.get(item.sourceKey);
    const reviewed = manifest.get(item.sourceKey);
    const slug = LEETCODE.exec(item.url)?.[1];
    if (!record) issues.push("not-in-recording");
    else {
      if (hashRecord(record) !== item.contentHash) issues.push("content-hash");
      if (
        record.title !== item.title ||
        record.externalUrl !== item.url ||
        record.topicId !== item.topicId ||
        record.patternId !== item.patternId ||
        record.difficulty !== item.difficulty
      )
        issues.push("recording-fields");
      if (
        JSON.stringify(record.listMemberships) !==
        JSON.stringify([selected.listMembership])
      )
        issues.push("list-membership");
      // Parsed question records carry no statement, examples or solution.
      if ("body" in record || "description" in record)
        issues.push("question-text");
    }
    if (
      !reviewed ||
      reviewed.kind !== "question" ||
      reviewed.contentHash !== item.contentHash ||
      reviewed.title !== item.title ||
      reviewed.url !== item.url
    )
      issues.push("manifest-identity");
    if (
      !slug ||
      `grind75:${slug}` !== item.sourceKey ||
      isPermanentlyLinkOnly({ url: item.url })
    )
      issues.push("outbound-url");
    if (issues.length) problems.set(item.sourceKey, issues);
  }
  return { decision: selected, source, evidence, problems };
}

type QuestionRow = typeof schema.questions.$inferSelect;

/** Ledger boundary and provenance of the stored row (all values exact). */
function rowProblems(
  row: QuestionRow,
  item: z.infer<typeof entry>,
  verified: Awaited<ReturnType<typeof verifyApprovalSource>>,
) {
  const { source, decision: d } = verified;
  const issues: string[] = [];
  const slug = LEETCODE.exec(item.url)?.[1];
  if (row.slug !== slug) issues.push("slug");
  if (row.body !== null) issues.push("question-text");
  if (
    row.title !== item.title ||
    row.externalUrl !== item.url ||
    row.topicId !== item.topicId ||
    row.patternId !== item.patternId ||
    row.difficulty !== item.difficulty
  )
    issues.push("row-fields");
  if (
    row.sourceRepo !== source.id ||
    row.sourceCommit !== d.sourceCommit ||
    row.license !== source.licenseId ||
    row.source !== source.workTitle ||
    !row.lastSynced
  )
    issues.push("provenance");
  const a = row.attribution;
  if (
    a.party !== source.creator ||
    a.acquisitionMethod !== "github-api" ||
    a.section !== "directory" ||
    a.licenseSnapshotHash !== source.licenseSha256 ||
    a.contentHash !== item.contentHash ||
    a.sourceUrl !== sourceFileUrl(source, d.sourceCommit, d.sourcePath) ||
    !a.notice.startsWith("MIT License") ||
    !a.notice.includes(source.creator) ||
    !a.modificationNote
  )
    issues.push("attribution");
  if (
    JSON.stringify(row.listMemberships) !== JSON.stringify([d.listMembership])
  )
    issues.push("list-membership");
  return issues;
}

/** Approves one stored question unchanged through the editorial service. */
export async function approveQuestionRow(
  db: DB,
  actorId: string,
  row: QuestionRow,
  mutation: z.infer<typeof editorialMutation>,
) {
  return writeEditorial(db, {
    ...mutation,
    aggregate: "question",
    action: "update",
    actorId,
    id: row.id,
    version: row.version,
    data: questionData.parse({
      slug: row.slug,
      title: row.title,
      body: row.body,
      topicId: row.topicId,
      patternId: row.patternId,
      difficulty: row.difficulty,
      externalUrl: row.externalUrl,
      source: row.source,
      sourceRepo: row.sourceRepo,
      sourceCommit: row.sourceCommit,
      license: row.license,
      lastSynced: row.lastSynced?.toISOString() ?? null,
      attribution: row.attribution,
      listMemberships: row.listMemberships,
      status: "approved",
    }),
  });
}

export async function applyQuestionApprovals(
  db: DB,
  actorId: string,
  raw: unknown,
  options: {
    decisionId: string;
    manifest: unknown;
    roadmapDefinitions: unknown;
    recordings?: string;
    dryRun?: boolean;
  },
) {
  z.string().uuid().parse(actorId);
  const verified = await verifyApprovalSource(raw, options.decisionId, {
    manifest: options.manifest,
    roadmapDefinitions: options.roadmapDefinitions,
    recordings: options.recordings ?? "data/prepkit-seed/repository-recordings",
  });
  const { decision: d } = verified;
  const reason = `Owner decision ${d.decidedAt} (${d.id}): approve this Grind 75 question. Verified against pinned MIT recording ${d.sourceCommit.slice(0, 12)}: title, topic/pattern, difficulty and outbound LeetCode URL only, no problem text, Yangshun Tay attribution and full provenance. LeetCode HEAD returns 403; link not machine-verified.`;
  const rollback = new Error("question-approval-dry-run-rollback");
  let outcomes: QuestionApprovalOutcome[] = [];
  try {
    await db.transaction(async (tx) => {
      const scoped = tx as unknown as DB;
      const [actor] = await tx
        .select()
        .from(schema.memberRoles)
        .where(eq(schema.memberRoles.userId, actorId))
        .for("share");
      if (actor?.role !== "admin")
        throw new QuestionApprovalError("seed-admin-required");
      // Plan first: every question must pass before anything is written.
      const plan: Array<{
        item: z.infer<typeof entry>;
        row: QuestionRow | null;
        outcome: QuestionApprovalOutcome;
      }> = [];
      for (const item of d.entries) {
        const outcome: QuestionApprovalOutcome = {
          sourceKey: item.sourceKey,
          slug: null,
          questionId: null,
          outcome: "refused",
          problems: [...(verified.problems.get(item.sourceKey) ?? [])],
        };
        const [derived] = await tx
          .select()
          .from(schema.derivedRecords)
          .where(
            and(
              eq(schema.derivedRecords.sourceRepo, d.sourceId),
              eq(schema.derivedRecords.sourceKey, item.sourceKey),
            ),
          );
        let row: QuestionRow | null = null;
        if (derived) {
          if (
            derived.entityType !== "question" ||
            derived.state !== "active" ||
            derived.contentHash !== item.contentHash ||
            derived.sourceCommit !== d.sourceCommit ||
            derived.sourcePath !== d.sourcePath ||
            derived.license !== verified.source.licenseId
          )
            outcome.problems.push("derived-record");
          [row = null] = await tx
            .select()
            .from(schema.questions)
            .where(eq(schema.questions.id, derived.entityId))
            .for("update");
          if (!row) outcome.problems.push("question-missing");
          else {
            outcome.problems.push(...rowProblems(row, item, verified));
            outcome.slug = row.slug;
            outcome.questionId = row.id;
            if (row.status === "retired") outcome.problems.push("retired");
            else if (!outcome.problems.length)
              outcome.outcome =
                row.status === "approved" ? "already-approved" : "approved";
          }
        } else {
          // Another repository owns this LeetCode problem (cross-source
          // deduplication). It is resolved only if already approved; this
          // decision does not approve another repository's record.
          const [other] = await tx
            .select({
              id: schema.questions.id,
              slug: schema.questions.slug,
              status: schema.questions.status,
              sourceRepo: schema.questions.sourceRepo,
            })
            .from(schema.questions)
            .innerJoin(
              schema.derivedRecords,
              and(
                eq(schema.derivedRecords.entityId, schema.questions.id),
                eq(schema.derivedRecords.entityType, "question"),
                eq(schema.derivedRecords.state, "active"),
              ),
            )
            .where(
              and(
                eq(schema.questions.externalUrl, item.url),
                isNull(schema.questions.body),
              ),
            );
          if (!other || other.sourceRepo === d.sourceId)
            outcome.problems.push("derived-record-missing");
          else {
            outcome.slug = other.slug;
            outcome.questionId = other.id;
            if (other.slug !== LEETCODE.exec(item.url)?.[1])
              outcome.problems.push("duplicate-reference-slug");
            if (other.status !== "approved")
              outcome.problems.push("duplicate-reference-not-approved");
            if (!outcome.problems.length)
              outcome.outcome = "duplicate-reference-approved";
          }
        }
        if (outcome.problems.length) outcome.outcome = "refused";
        plan.push({ item, row, outcome });
      }
      outcomes = plan.map((p) => p.outcome);
      if (outcomes.some((o) => o.outcome === "refused"))
        throw new QuestionApprovalError("question-approval-review-required", {
          dryRun: Boolean(options.dryRun),
          decision: d.id,
          questions: outcomes,
        });
      for (const { item, row, outcome } of plan) {
        if (outcome.outcome !== "approved" || !row) continue;
        const mutation = editorialMutation.parse({
          idempotencyKey: `question-approval:v1:${d.id}:${item.contentHash}`,
          reason,
        });
        await approveQuestionRow(scoped, actorId, row, mutation);
      }
      if (options.dryRun) throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
  const count = (kind: QuestionApprovalOutcome["outcome"]) =>
    outcomes.filter((o) => o.outcome === kind).length;
  return {
    dryRun: Boolean(options.dryRun),
    decision: d.id,
    total: outcomes.length,
    approved: count("approved"),
    alreadyApproved: count("already-approved"),
    duplicateReferenceApproved: count("duplicate-reference-approved"),
    questions: outcomes,
  };
}

export async function readApprovalInputs(
  file: string,
  manifestFile: string,
  definitionsFile: string,
) {
  const load = async (name: string) =>
    JSON.parse(await readFile(name, "utf8")) as unknown;
  return {
    raw: await load(file),
    manifest: await load(manifestFile),
    roadmapDefinitions: await load(definitionsFile),
  };
}
