import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { and, asc, eq, ne, notInArray, sql } from "drizzle-orm";
import {
  type OriginalQuestion,
  originalQuestionFile,
} from "../../src/lib/prepkit/original-questions";
import type { DB } from "../../src/server/db/client";
import {
  editorialAuditEvents,
  originalQuestions,
} from "../../src/server/db/schema";

export const ORIGINAL_QUESTIONS_DIR = "data/prepkit-seed/original-questions";

export type OriginalQuestionProblem = { file: string; message: string };

/**
 * Reads every batch file, validates it against the contract and checks
 * cross-file invariants (unique slugs, unique English titles and prompts).
 * Returns the questions in a stable slug order plus every problem found.
 */
export async function readOriginalQuestions(dir = ORIGINAL_QUESTIONS_DIR) {
  const problems: OriginalQuestionProblem[] = [];
  const questions: OriginalQuestion[] = [];
  let names: string[] = [];
  try {
    names = (await readdir(dir))
      .filter((name) => name.endsWith(".json"))
      .sort();
  } catch {
    return { questions, problems, files: 0 };
  }
  const seen = new Map<string, string>();
  const titles = new Map<string, string>();
  const prompts = new Map<string, string>();
  for (const name of names) {
    const file = path.join(dir, name);
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(file, "utf8"));
    } catch (error) {
      problems.push({
        file,
        message: `invalid JSON: ${(error as Error).message}`,
      });
      continue;
    }
    const parsed = originalQuestionFile.safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues.slice(0, 20))
        problems.push({
          file,
          message: `${issue.path.join(".")}: ${issue.message}`,
        });
      continue;
    }
    for (const question of parsed.data.questions) {
      const where = `${file}#${question.slug}`;
      const prior = seen.get(question.slug);
      if (prior)
        problems.push({
          file,
          message: `duplicate slug ${question.slug} (also ${prior})`,
        });
      seen.set(question.slug, where);
      // The contract requires every locale; `en` is always present here.
      const english = question.copies.en;
      if (!english) continue;
      const title = english.title.trim().toLowerCase();
      if (titles.has(title))
        problems.push({
          file,
          message: `duplicate English title "${english.title}" (also ${titles.get(title)})`,
        });
      titles.set(title, where);
      const prompt = english.prompt.trim().toLowerCase();
      if (prompts.has(prompt))
        problems.push({
          file,
          message: `duplicate English prompt (also ${prompts.get(prompt)})`,
        });
      prompts.set(prompt, where);
      questions.push(question);
    }
  }
  questions.sort((a, b) => a.slug.localeCompare(b.slug));
  return { questions, problems, files: names.length };
}

export function originalQuestionSummary(
  questions: readonly OriginalQuestion[],
) {
  const count = (key: (q: OriginalQuestion) => string | null) =>
    questions.reduce<Record<string, number>>((acc, q) => {
      const value = key(q);
      if (value) acc[value] = (acc[value] ?? 0) + 1;
      return acc;
    }, {});
  return {
    total: questions.length,
    byKind: count((q) => q.kind),
    byTopic: count((q) => q.topicId),
    byLanguage: count((q) => q.languageId),
  };
}

// ── Audited import ──────────────────────────────────────────────────────────

/** Stable service identity in the editorial audit aggregate; not a user. */
export const ORIGINAL_QUESTION_ACTOR = "5f0c7a2e-8d4b-5c1a-9e37-2b6d0f4a1c58";

const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.keys(value as Record<string, unknown>)
            .sort()
            .map((key) => [
              key,
              canonical((value as Record<string, unknown>)[key]),
            ]),
        )
      : value;

/** SHA-256 of the canonical JSON of one validated question record. */
export function originalQuestionHash(question: OriginalQuestion) {
  return createHash("sha256")
    .update(JSON.stringify(canonical(question)))
    .digest("hex");
}

/** Text behind the generated `search_vector`: titles in every locale plus the English prompt. */
export function originalQuestionSearchText(question: OriginalQuestion) {
  return [
    question.copies.en?.title,
    question.copies.en?.prompt,
    ...Object.entries(question.copies)
      .filter(([locale]) => locale !== "en")
      .map(([, copy]) => copy.title),
    question.topicId,
    question.languageId,
    question.patternId,
  ]
    .filter(Boolean)
    .join(" ")
    .slice(0, 8000);
}

export type OriginalQuestionAction =
  | "approve"
  | "revise"
  | "restore"
  | "retire"
  | "unchanged";

export type OriginalQuestionImportReport = {
  dryRun: boolean;
  files: number;
  before: { approved: number; digest: string };
  after: { approved: number; digest: string };
  approved: number;
  revised: number;
  restored: number;
  retired: number;
  unchanged: number;
  questions: Array<{ slug: string; action: OriginalQuestionAction }>;
};

class ImportAbort extends Error {}

/** Approved count and a digest over `slug:content_hash`, in slug order. */
async function publicationDigest(db: Pick<DB, "execute">) {
  const [row] = await db.execute<{ approved: number; digest: string }>(sql`
    select count(*)::int as approved,
           md5(coalesce(string_agg(slug || ':' || content_hash, ',' order by slug), '')) as digest
    from prepkit_original_questions where status = 'approved'`);
  return { approved: Number(row?.approved ?? 0), digest: row?.digest ?? "" };
}

/**
 * The audited publication path for PrepKit original questions.
 *
 * Every file is read and validated first (contract, cross-file uniqueness,
 * no future review dates, registry ids present in the database). Any problem
 * aborts before a single write. Then, in one transaction, each question is
 * upserted by slug and set `approved`; an approved row with the same content
 * hash is left untouched, so a replay is a no-op. Each insert, revision,
 * restoration or retirement appends one `prepkit_editorial_audit_events` row
 * (aggregate `original_question`). A slug no longer in the files becomes
 * `retired`; rows are never deleted. `dryRun` rolls the transaction back
 * after the report is built.
 */
export async function importOriginalQuestions(
  db: DB,
  options: { dryRun: boolean; dir?: string; now?: Date },
): Promise<OriginalQuestionImportReport> {
  const now = options.now ?? new Date();
  const { questions, problems, files } = await readOriginalQuestions(
    options.dir ?? ORIGINAL_QUESTIONS_DIR,
  );
  const issues = problems.map(
    (problem) => `${problem.file}: ${problem.message}`,
  );
  // An empty or missing directory would retire every published question.
  if (files === 0 || questions.length === 0)
    issues.push("no original question files to import");
  for (const question of questions)
    if (Date.parse(question.reviewedAt) > now.getTime())
      issues.push(`${question.slug}: reviewedAt is in the future`);
  const registry = async (table: string) =>
    new Set(
      (
        await db.execute<{ id: string }>(
          sql`select id from ${sql.identifier(table)}`,
        )
      ).map((row) => row.id),
    );
  const [topicIds, patternIds, languageIds, difficultyIds] = await Promise.all([
    registry("prepkit_topics"),
    registry("prepkit_question_patterns"),
    registry("prepkit_languages"),
    registry("prepkit_difficulty_levels"),
  ]);
  for (const question of questions) {
    if (!topicIds.has(question.topicId))
      issues.push(`${question.slug}: topic ${question.topicId} is not seeded`);
    if (question.patternId && !patternIds.has(question.patternId))
      issues.push(
        `${question.slug}: pattern ${question.patternId} is not seeded`,
      );
    if (question.languageId && !languageIds.has(question.languageId))
      issues.push(
        `${question.slug}: language ${question.languageId} is not seeded`,
      );
    if (!difficultyIds.has(question.difficulty))
      issues.push(
        `${question.slug}: difficulty ${question.difficulty} is not seeded`,
      );
  }
  if (issues.length)
    throw new Error(`original-questions-invalid\n${issues.join("\n")}`);

  const report: OriginalQuestionImportReport = {
    dryRun: options.dryRun,
    files,
    before: await publicationDigest(db),
    after: { approved: 0, digest: "" },
    approved: 0,
    revised: 0,
    restored: 0,
    retired: 0,
    unchanged: 0,
    questions: [],
  };
  const audit = async (
    tx: Parameters<Parameters<DB["transaction"]>[0]>[0],
    input: {
      entityId: string;
      slug: string;
      action: Exclude<OriginalQuestionAction, "unchanged">;
      hash: string;
      reason: string;
      verifiedAt: Date | null;
    },
  ) => {
    const base = createHash("sha256")
      .update(`original_question:${input.slug}:${input.action}:${input.hash}`)
      .digest("hex");
    const [prior] = await tx
      .select({ id: editorialAuditEvents.id })
      .from(editorialAuditEvents)
      .where(
        and(
          eq(editorialAuditEvents.actorUserId, ORIGINAL_QUESTION_ACTOR),
          eq(editorialAuditEvents.idempotencyKey, base),
        ),
      );
    // The same decision repeated later (for example a question retired,
    // restored and retired again) is a new event under a dated key.
    await tx.insert(editorialAuditEvents).values({
      actorUserId: ORIGINAL_QUESTION_ACTOR,
      aggregate: "original_question",
      entityId: input.entityId,
      action: input.action,
      reason: input.reason,
      idempotencyKey: prior
        ? createHash("sha256")
            .update(`${base}:${now.toISOString()}`)
            .digest("hex")
        : base,
      requestHash: input.hash,
      verifiedAt: input.verifiedAt,
    });
  };

  try {
    await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext('prepkit-original-questions-import'))`,
      );
      for (const question of questions) {
        const hash = originalQuestionHash(question);
        const [existing] = await tx
          .select({
            id: originalQuestions.id,
            status: originalQuestions.status,
            contentHash: originalQuestions.contentHash,
            version: originalQuestions.version,
          })
          .from(originalQuestions)
          .where(eq(originalQuestions.slug, question.slug))
          .for("update");
        if (existing?.status === "approved" && existing.contentHash === hash) {
          report.unchanged++;
          report.questions.push({ slug: question.slug, action: "unchanged" });
          continue;
        }
        const values = {
          kind: question.kind,
          topicId: question.topicId,
          patternId: question.patternId,
          languageId: question.languageId,
          roleIds: question.roleIds,
          difficulty: question.difficulty,
          snippet: question.snippet,
          seniority: question.seniority ?? null,
          rubricDimensions: question.rubricDimensions ?? null,
          copies: question.copies,
          contentHash: hash,
          status: "approved",
          reviewedAt: new Date(question.reviewedAt),
          searchText: originalQuestionSearchText(question),
          updatedAt: now,
        };
        const action: Exclude<OriginalQuestionAction, "unchanged" | "retire"> =
          !existing
            ? "approve"
            : existing.contentHash === hash
              ? "restore"
              : "revise";
        const [row] = existing
          ? await tx
              .update(originalQuestions)
              .set({
                ...values,
                version:
                  action === "revise" ? existing.version + 1 : existing.version,
              })
              .where(eq(originalQuestions.id, existing.id))
              .returning({ id: originalQuestions.id })
          : await tx
              .insert(originalQuestions)
              .values({ slug: question.slug, ...values, createdAt: now })
              .returning({ id: originalQuestions.id });
        if (!row) throw new Error("original-question-write-failed");
        await audit(tx, {
          entityId: row.id,
          slug: question.slug,
          action,
          hash,
          reason: `PrepKit editors: original question reviewed ${question.reviewedAt}`,
          verifiedAt: new Date(question.reviewedAt),
        });
        report.questions.push({ slug: question.slug, action });
        if (action === "approve") report.approved++;
        else if (action === "revise") report.revised++;
        else report.restored++;
      }
      const kept = questions.map((question) => question.slug);
      const removed = await tx
        .select({
          id: originalQuestions.id,
          slug: originalQuestions.slug,
          contentHash: originalQuestions.contentHash,
        })
        .from(originalQuestions)
        .where(
          and(
            ne(originalQuestions.status, "retired"),
            notInArray(originalQuestions.slug, kept),
          ),
        )
        .orderBy(asc(originalQuestions.slug))
        .for("update");
      for (const row of removed) {
        await tx
          .update(originalQuestions)
          .set({ status: "retired", updatedAt: now })
          .where(eq(originalQuestions.id, row.id));
        await audit(tx, {
          entityId: row.id,
          slug: row.slug,
          action: "retire",
          hash: row.contentHash,
          reason: "PrepKit editors: removed from the original question files",
          verifiedAt: null,
        });
        report.retired++;
        report.questions.push({ slug: row.slug, action: "retire" });
      }
      report.after = await publicationDigest(tx);
      if (options.dryRun) throw new ImportAbort();
    });
  } catch (error) {
    if (!(error instanceof ImportAbort)) throw error;
  }
  return report;
}
