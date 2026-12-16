import "server-only";

import { detectPolicyChanges } from "../../../scripts/prepkit-company-policy-changes.mjs";

import { createHash } from "node:crypto";
import { and, count, eq, ilike, inArray, notInArray, sql } from "drizzle-orm";
import { z } from "zod";

import {
  type CompanyData,
  POLICY_DISCLOSURE_KEY,
  type QuestionData,
  companyData,
  isPolicyStale,
  questionData,
} from "@/lib/prepkit/companies";
import { ANTI_REPEAT_WINDOW, INTERVIEW_MODES } from "@/lib/prepkit/interview";
import {
  type CatalogQuestion,
  type PracticeQuestion,
  type PracticeQuestionNotice,
  QUESTION_INDEX_MAX_PAGE,
  QUESTION_INDEX_PAGE_SIZE,
  type QuestionCatalogFilters,
  originalQuestionMode,
  questionModeForTopic,
  topicsForMode,
} from "@/lib/prepkit/question-modes";
import type { Locale } from "@/lib/seo/site";
import type { DB } from "@/server/db/client";
import {
  companies,
  companyChanges,
  companyQuestions,
  editorialAuditEvents,
  memberRoles,
  questions,
  sourceRepositories,
} from "@/server/db/schema";
import { originalQuestionBySlug } from "@/server/prepkit/original-question-record";

export class EditorialError extends Error {
  constructor(
    readonly code: "BAD_REQUEST" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT",
  ) {
    super(code);
  }
}

const RESTRICTED_HOST = /(^|\.)(roadmap\.sh|neetcode\.io)$/;

/** Link-only: the source is LINK_ONLY or the URL points at a restricted host. */
export function isLinkOnly(url: string, classification: string | null) {
  const target = new URL(url);
  return (
    classification === "LINK_ONLY" ||
    RESTRICTED_HOST.test(target.hostname) ||
    (target.hostname === "github.com" &&
      /^\/kamranahmedse\/developer-roadmap(?:\/|$)/i.test(target.pathname))
  );
}

type QuestionRow = typeof questions.$inferSelect;

function sortedJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(sortedJson).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${sortedJson(v)}`)
      .join(",")}}`;
  return JSON.stringify(value ?? null);
}

/** Ingested questions keep source, license and attribution read-only. */
export function isIngestedQuestion(
  current: Pick<QuestionRow, "sourceCommit" | "attribution">,
) {
  return (
    current.sourceCommit !== null ||
    ["git", "github-api", "firecrawl"].includes(
      current.attribution.acquisitionMethod,
    )
  );
}

/**
 * Editorial update rules for an existing question, checked against the locked
 * row. Ingested provenance is immutable. A link-only record may change only
 * its title, URL and lifecycle status, and must stay link-only, so changing
 * the source or URL cannot lift the restriction. Ingestion writes through its
 * own authorized path and is not affected.
 */
export function questionUpdateAllowed(
  current: QuestionRow,
  classification: string | null,
  data: QuestionData,
) {
  const lastSynced = (value: Date | string | null) =>
    value === null ? null : new Date(value).getTime();
  const sameProvenance =
    current.sourceRepo === data.sourceRepo &&
    current.sourceCommit === data.sourceCommit &&
    current.license === data.license &&
    current.source === data.source &&
    lastSynced(current.lastSynced) === lastSynced(data.lastSynced) &&
    sortedJson(current.attribution) === sortedJson(data.attribution);
  if (isIngestedQuestion(current) && !sameProvenance) return false;
  if (!isLinkOnly(current.externalUrl, classification)) return true;
  return (
    sameProvenance &&
    isLinkOnly(data.externalUrl, classification) &&
    current.slug === data.slug &&
    current.body === data.body &&
    current.topicId === data.topicId &&
    current.patternId === data.patternId &&
    current.difficulty === data.difficulty &&
    sortedJson([...current.listMemberships].sort()) ===
      sortedJson(data.listMemberships)
  );
}

type PublicCompany = typeof companies.$inferSelect & {
  policyStale: boolean;
  policyDisclosureKey: typeof POLICY_DISCLOSURE_KEY;
  relatedQuestions: Array<{
    slug: string;
    title: string;
    directAnswer: string;
  }>;
};

function publicCompany(
  row: typeof companies.$inferSelect,
  relatedQuestions: PublicCompany["relatedQuestions"],
): PublicCompany {
  return {
    ...row,
    // Seed snapshots include internal review evidence. Public readers receive
    // only citation fields, never reviewer identities or acquisition internals.
    policyEvidence: row.policyEvidence.map((evidence) => ({
      sourceUrl: evidence.sourceUrl,
      sourcePublishedAt: evidence.sourcePublishedAt,
      evidenceStatus: evidence.evidenceStatus,
      contentHash: evidence.contentHash,
    })),
    policyStale:
      row.verificationStatus === "unverified" ||
      row.allowsAI === "unknown" ||
      isPolicyStale(row.verifiedAt, row.policyStaleDays),
    policyDisclosureKey: POLICY_DISCLOSURE_KEY,
    relatedQuestions,
  };
}

export async function companyBySlug(db: DB, slug: string) {
  const [row] = await db
    .select()
    .from(companies)
    .where(and(eq(companies.slug, slug), eq(companies.status, "approved")))
    .limit(1);
  if (!row) throw new EditorialError("NOT_FOUND");
  const related = await db.execute<{
    slug: string;
    title: string;
    directAnswer: string;
  }>(sql`
    select q.slug, q.title, cq.direct_answer as "directAnswer"
    from prepkit_company_questions cq
    join prepkit_questions q on q.id = cq.question_id
    where cq.company_id = ${row.id} and q.status = 'approved'
    order by cq.sort_order, q.title, q.id
  `);
  return publicCompany(row, Array.from(related));
}

export async function companiesByPolicy(
  db: DB,
  allowsAI?: CompanyData["allowsAI"],
  query = "",
  limit = 50,
) {
  const rows = await db
    .select()
    .from(companies)
    .where(
      and(
        eq(companies.status, "approved"),
        allowsAI ? eq(companies.allowsAI, allowsAI) : undefined,
        query
          ? sql`(${companies.searchVector} @@ websearch_to_tsquery('simple', ${query}) or similarity(lower(${companies.name}), lower(${query})) > 0.2)`
          : undefined,
      ),
    )
    .orderBy(companies.name, companies.id)
    .limit(limit);
  return rows.map((row) => publicCompany(row, []));
}

/** Prompt 61 P4.2: approved company count and newest change, for discovery. */
export async function approvedCompanyFacts(db: DB) {
  const [row] = await db
    .select({
      total: count(),
      updatedAt: sql<string | null>`max(${companies.updatedAt})::text`,
    })
    .from(companies)
    .where(eq(companies.status, "approved"));
  return {
    total: Number(row?.total ?? 0),
    updatedAt: row?.updatedAt ? new Date(row.updatedAt).toISOString() : null,
  };
}

export async function questionBySlug(db: DB, slug: string) {
  const [row] = await db
    .select()
    .from(questions)
    .where(and(eq(questions.slug, slug), eq(questions.status, "approved")))
    .limit(1);
  if (!row) throw new EditorialError("NOT_FOUND");
  return { ...row, policyDisclosureKey: POLICY_DISCLOSURE_KEY };
}

export async function questionIndex(
  db: DB,
  input: {
    topicId?: string;
    patternId?: string;
    query?: string;
    limit: number;
  },
) {
  const rows = await db
    .select()
    .from(questions)
    .where(
      and(
        eq(questions.status, "approved"),
        input.topicId ? eq(questions.topicId, input.topicId) : undefined,
        input.patternId ? eq(questions.patternId, input.patternId) : undefined,
        input.query
          ? sql`(${questions.searchVector} @@ websearch_to_tsquery('simple', ${input.query}) or similarity(lower(${questions.title}), lower(${input.query})) > 0.2)`
          : undefined,
      ),
    )
    .orderBy(questions.title, questions.id)
    .limit(input.limit);
  return rows.map((row) => ({
    ...row,
    policyDisclosureKey: POLICY_DISCLOSURE_KEY,
  }));
}

// ── Public question catalog (prompt 61 P2.3) ───────────────────────────────

/** A literal `LIKE` fragment: `%`, `_` and the escape character match themselves. */
function likeLiteral(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/** Filters every catalog read shares. Unknown topics or modes match nothing. */
function catalogWhere(filters: QuestionCatalogFilters) {
  const modeTopics = filters.mode ? topicsForMode(filters.mode) : null;
  const search = filters.query?.trim();
  return and(
    eq(questions.status, "approved"),
    // P1-5: titles stay in their source language; the search is a plain,
    // case-insensitive substring match on the title.
    search ? ilike(questions.title, `%${likeLiteral(search)}%`) : undefined,
    modeTopics
      ? modeTopics.length
        ? inArray(questions.topicId, modeTopics)
        : sql`false`
      : undefined,
    filters.topic ? eq(questions.topicId, filters.topic) : undefined,
    filters.difficulty
      ? eq(questions.difficulty, filters.difficulty)
      : undefined,
    // Company association only from reviewed evidence rows, and only for an
    // approved company. Nothing is inferred from titles or sources.
    filters.company
      ? sql`exists (select 1 from prepkit_company_questions cq join prepkit_companies c on c.id = cq.company_id where cq.question_id = ${questions.id} and c.slug = ${filters.company} and c.status = 'approved')`
      : undefined,
  );
}

async function catalogCompanies(db: DB, questionIds: string[]) {
  const byQuestion = new Map<string, Array<{ slug: string; name: string }>>();
  if (!questionIds.length) return byQuestion;
  const rows = await db
    .select({
      questionId: companyQuestions.questionId,
      slug: companies.slug,
      name: companies.name,
    })
    .from(companyQuestions)
    .innerJoin(companies, eq(companies.id, companyQuestions.companyId))
    .where(
      and(
        inArray(companyQuestions.questionId, questionIds),
        eq(companies.status, "approved"),
      ),
    )
    .orderBy(companies.name, companies.slug);
  for (const row of rows) {
    const list = byQuestion.get(row.questionId) ?? [];
    list.push({ slug: row.slug, name: row.name });
    byQuestion.set(row.questionId, list);
  }
  return byQuestion;
}

async function toCatalog(
  db: DB,
  rows: QuestionRow[],
): Promise<CatalogQuestion[]> {
  const byQuestion = await catalogCompanies(
    db,
    rows.map((row) => row.id),
  );
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    topicId: row.topicId,
    patternId: row.patternId,
    difficulty: row.difficulty,
    mode: questionModeForTopic(row.topicId),
    externalUrl: row.externalUrl,
    license: row.license,
    sourceRepo: row.sourceRepo,
    sourceCommit: row.sourceCommit,
    lastSynced: row.lastSynced ? row.lastSynced.toISOString() : null,
    attribution: row.attribution,
    listMemberships: row.listMemberships,
    companies: byQuestion.get(row.id) ?? [],
  }));
}

/** One bounded page of approved questions, in title order. */
export async function questionCatalog(
  db: DB,
  input: QuestionCatalogFilters & {
    page: number;
    pageSize?: number;
    around?: string;
  },
) {
  const pageSize = Math.min(
    Math.max(input.pageSize ?? QUESTION_INDEX_PAGE_SIZE, 1),
    100,
  );
  let page = Math.min(Math.max(input.page, 1), QUESTION_INDEX_MAX_PAGE);
  const where = catalogWhere(input);
  const [counted] = await db
    .select({ total: count() })
    .from(questions)
    .where(where);
  const total = Number(counted?.total ?? 0);
  if (input.around) {
    // P1-5: the page holding `around` in title order, if it matches.
    const [target] = await db
      .select({ title: questions.title, id: questions.id })
      .from(questions)
      .where(and(where, eq(questions.id, input.around)))
      .limit(1);
    if (target) {
      const [before] = await db
        .select({ total: count() })
        .from(questions)
        .where(
          and(
            where,
            sql`(${questions.title}, ${questions.id}) < (${target.title}, ${target.id}::uuid)`,
          ),
        );
      page = Math.min(
        Math.floor(Number(before?.total ?? 0) / pageSize) + 1,
        QUESTION_INDEX_MAX_PAGE,
      );
    }
  }
  const rows = await db
    .select()
    .from(questions)
    .where(where)
    .orderBy(questions.title, questions.id)
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return {
    items: await toCatalog(db, rows),
    total,
    page,
    pageSize,
    pageCount: Math.ceil(total / pageSize),
  };
}

/**
 * Filter choices for the index: what approved questions actually exist, and
 * the approved companies that reviewed evidence links to them. `updatedAt` is
 * the newest approved question change, for the sitemap entry.
 */
export async function questionCatalogFacets(db: DB) {
  const approved = eq(questions.status, "approved");
  const [summary] = await db
    .select({
      total: count(),
      updatedAt: sql<Date | string | null>`max(${questions.updatedAt})`,
    })
    .from(questions)
    .where(approved);
  const topicRows = await db
    .select({ id: questions.topicId, count: count() })
    .from(questions)
    .where(approved)
    .groupBy(questions.topicId)
    .orderBy(questions.topicId);
  const difficultyRows = await db
    .select({ id: questions.difficulty, count: count() })
    .from(questions)
    .where(approved)
    .groupBy(questions.difficulty);
  const companyRows = await db
    .select({
      slug: companies.slug,
      name: companies.name,
      count: sql<number>`count(distinct ${questions.id})::int`,
    })
    .from(companyQuestions)
    .innerJoin(companies, eq(companies.id, companyQuestions.companyId))
    .innerJoin(questions, eq(questions.id, companyQuestions.questionId))
    .where(and(approved, eq(companies.status, "approved")))
    .groupBy(companies.slug, companies.name)
    .orderBy(companies.name, companies.slug);
  const topics = topicRows.map((row) => ({
    id: row.id,
    count: Number(row.count),
  }));
  const difficultyOrder = ["easy", "medium", "hard"];
  return {
    total: Number(summary?.total ?? 0),
    updatedAt: summary?.updatedAt
      ? new Date(summary.updatedAt).toISOString()
      : null,
    topics,
    difficulties: difficultyRows
      .map((row) => ({ id: row.id, count: Number(row.count) }))
      .sort(
        (a, b) =>
          difficultyOrder.indexOf(a.id) - difficultyOrder.indexOf(b.id) ||
          a.id.localeCompare(b.id),
      ),
    companies: companyRows.map((row) => ({
      slug: row.slug,
      name: row.name,
      count: Number(row.count),
    })),
    modes: INTERVIEW_MODES.map((mode) => ({
      id: mode,
      count: topics
        .filter((topic) => questionModeForTopic(topic.id) === mode)
        .reduce((sum, topic) => sum + topic.count, 0),
    })),
  };
}

export type RandomCatalogResult =
  | { kind: "question"; question: CatalogQuestion }
  | { kind: "exhausted"; total: number }
  | { kind: "empty" };

/**
 * A random approved question matching the filters, skipping `excludeIds`
 * (the member's last 40 catalog questions). When every match was practiced
 * recently the result says so instead of repeating one.
 */
export async function randomCatalogQuestion(
  db: DB,
  filters: QuestionCatalogFilters,
  excludeIds: string[],
): Promise<RandomCatalogResult> {
  const where = catalogWhere(filters);
  const exclude = excludeIds.slice(0, ANTI_REPEAT_WINDOW);
  const [row] = await db
    .select()
    .from(questions)
    .where(
      and(
        where,
        exclude.length ? notInArray(questions.id, exclude) : undefined,
      ),
    )
    .orderBy(sql`random()`)
    .limit(1);
  if (row) {
    const [question] = await toCatalog(db, [row]);
    if (question) return { kind: "question", question };
  }
  const [counted] = await db
    .select({ total: count() })
    .from(questions)
    .where(where);
  const total = Number(counted?.total ?? 0);
  return total ? { kind: "exhausted", total } : { kind: "empty" };
}

export type PracticeQuestionResult =
  | { status: "ok"; question: PracticeQuestion }
  | { status: PracticeQuestionNotice };

/**
 * Server validation for `?question=<slug>` on the practice page. Only an
 * approved question with a registry mode can be preselected; anything else
 * falls back to the picker with a notice that names no other content.
 */
export async function practiceQuestion(
  db: DB,
  slug: string,
  locale: Locale = "en",
): Promise<PracticeQuestionResult> {
  const [row] = await db
    .select({
      id: questions.id,
      slug: questions.slug,
      title: questions.title,
      topicId: questions.topicId,
    })
    .from(questions)
    .where(and(eq(questions.slug, slug), eq(questions.status, "approved")))
    .limit(1);
  if (!row) {
    // Prompt 64 P1-1: a PrepKit original practice question, by its slug.
    const original = await originalQuestionBySlug(db, slug);
    if (!original) return { status: "unavailable" };
    const copy = original.copies[locale] ?? original.copies.en;
    if (!copy) return { status: "unavailable" };
    return {
      status: "ok",
      question: {
        id: original.id,
        slug: original.slug,
        title: copy.title,
        mode: originalQuestionMode(original.kind, original.topicId),
        origin: "original",
      },
    };
  }
  const mode = questionModeForTopic(row.topicId);
  if (!mode) return { status: "unmapped" };
  return {
    status: "ok",
    question: { id: row.id, slug: row.slug, title: row.title, mode },
  };
}

const policyEvidenceSchema = z
  .array(
    z
      .object({
        sourceUrl: z
          .string()
          .url()
          .refine((url) => {
            const parsed = new URL(url);
            return (
              parsed.protocol === "https:" &&
              !parsed.username &&
              !parsed.password
            );
          }),
        sourcePublishedAt: z.string().date(),
        evidenceStatus: z.enum([
          "verified_primary",
          "verified_corroborated",
          "unverified",
        ]),
        contentHash: z.string().regex(/^(sha256:)?[a-f0-9]{64}$/),
      })
      .strict(),
  )
  .max(100);

const companyReferencesSchema = z
  .array(
    z
      .object({
        companyId: z.string().uuid(),
        directAnswer: z.string().trim().min(1).max(500),
        sortOrder: z.number().int().min(0).max(10000),
      })
      .strict(),
  )
  .max(100)
  .superRefine((rows, ctx) => {
    if (new Set(rows.map((r) => r.companyId)).size !== rows.length)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Duplicate company reference",
      });
  });

type WriteInput = {
  aggregate: "company" | "question";
  action: "create" | "update" | "retire";
  actorId: string;
  idempotencyKey: string;
  reason: string;
  id?: string;
  version?: number;
  data?: CompanyData | QuestionData;
  policyEvidence?: z.infer<typeof policyEvidenceSchema>;
  companyReferences?: z.infer<typeof companyReferencesSchema>;
};

/** Editorial records are global. The actor role and supplied target/version are
 * re-read under transaction locks; the audit row makes retries deterministic. */
export async function writeEditorial(db: DB, raw: WriteInput) {
  const parsedData =
    raw.data &&
    (raw.aggregate === "company" ? companyData : questionData).safeParse(
      raw.data,
    );
  if (parsedData && !parsedData.success)
    throw new EditorialError("BAD_REQUEST");
  const evidence =
    raw.policyEvidence === undefined
      ? undefined
      : policyEvidenceSchema.safeParse(raw.policyEvidence);
  if (
    evidence &&
    (!evidence.success ||
      raw.aggregate !== "company" ||
      raw.action === "retire")
  )
    throw new EditorialError("BAD_REQUEST");
  const references =
    raw.companyReferences === undefined
      ? undefined
      : companyReferencesSchema.safeParse(raw.companyReferences);
  if (
    references &&
    (!references.success ||
      raw.aggregate !== "question" ||
      raw.action === "retire")
  )
    throw new EditorialError("BAD_REQUEST");
  const input = {
    ...raw,
    ...(references?.success ? { companyReferences: references.data } : {}),
    data: parsedData ? parsedData.data : undefined,
    ...(evidence?.success ? { policyEvidence: evidence.data } : {}),
  };
  if (input.action !== "retire" && !input.data)
    throw new EditorialError("BAD_REQUEST");
  if (input.aggregate === "company" && input.data) {
    // Policy evidence cannot be dated in the future (that would never go
    // stale), and the verifier is the signed-in admin, not a client value.
    const company = input.data as CompanyData;
    const today = new Date().toISOString().slice(0, 10);
    if (company.verifiedAt > today || company.sourcePublishedAt > today)
      throw new EditorialError("BAD_REQUEST");
    input.data = { ...company, verifiedBy: input.actorId };
  }
  const key = createHash("sha256").update(input.idempotencyKey).digest("hex");
  const requestHash = createHash("sha256")
    .update(JSON.stringify(input))
    .digest("hex");
  return db.transaction(async (tx) => {
    const [actor] = await tx
      .select()
      .from(memberRoles)
      .where(eq(memberRoles.userId, input.actorId))
      .for("share");
    if (actor?.role !== "admin") throw new EditorialError("FORBIDDEN");
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`editorial:${input.actorId}:${key}`}))`,
    );
    const [prior] = await tx
      .select()
      .from(editorialAuditEvents)
      .where(
        and(
          eq(editorialAuditEvents.actorUserId, input.actorId),
          eq(editorialAuditEvents.idempotencyKey, key),
        ),
      );
    if (prior) {
      if (prior.requestHash !== requestHash)
        throw new EditorialError("CONFLICT");
      return { id: prior.entityId, replayed: true };
    }
    const table = input.aggregate === "company" ? companies : questions;
    let entityId = input.id;
    if (input.action === "create") {
      const values =
        input.aggregate === "company"
          ? companyValues(input.data as CompanyData, input.policyEvidence)
          : questionValues(input.data as QuestionData);
      const [created] = await tx
        .insert(table)
        .values(values as never)
        .returning({ id: table.id });
      entityId = created?.id;
    } else {
      if (!input.id || !input.version) throw new EditorialError("BAD_REQUEST");
      const [target] = await tx
        .select()
        .from(table)
        .where(eq(table.id, input.id))
        .for("update");
      if (!target) throw new EditorialError("NOT_FOUND");
      if (target.version !== input.version)
        throw new EditorialError("CONFLICT");
      if (input.aggregate === "question" && input.action === "update") {
        const current = target as QuestionRow;
        const [source] = current.sourceRepo
          ? await tx
              .select({ classification: sourceRepositories.classification })
              .from(sourceRepositories)
              .where(eq(sourceRepositories.id, current.sourceRepo))
              .for("share")
          : [];
        if (
          !questionUpdateAllowed(
            current,
            source?.classification ?? null,
            input.data as QuestionData,
          )
        )
          throw new EditorialError("BAD_REQUEST");
      }
      const values =
        input.action === "retire"
          ? {
              status: "retired",
              version: input.version + 1,
              updatedAt: new Date(),
            }
          : input.aggregate === "company"
            ? {
                ...companyValues(
                  input.data as CompanyData,
                  input.policyEvidence,
                ),
                version: input.version + 1,
                updatedAt: new Date(),
              }
            : {
                ...questionValues(input.data as QuestionData),
                version: input.version + 1,
                updatedAt: new Date(),
              };
      await tx
        .update(table)
        .set(values as never)
        .where(and(eq(table.id, input.id), eq(table.version, input.version)));
      // Prompt 67 C.2: a changed AI policy becomes draft change entries,
      // through the same detector as the policy seed, so the same edit by
      // either path gives the same entry and is never recorded twice.
      if (input.aggregate === "company" && input.action === "update") {
        const entries = detectPolicyChanges(
          target as typeof companies.$inferSelect,
          values as Partial<typeof companies.$inferSelect>,
          input.id,
        );
        if (entries.length)
          await tx
            .insert(companyChanges)
            .values(
              entries.map((entry) => ({
                companyId: entry.companyId,
                changeType: entry.changeType,
                field: entry.field,
                oldValue: entry.oldValue,
                newValue: entry.newValue,
                sourceUrl: entry.sourceUrl,
                sourceDate: entry.sourceDate,
                origin: "admin" as const,
                idempotencyKey: entry.idempotencyKey,
              })),
            )
            .onConflictDoNothing({ target: companyChanges.idempotencyKey });
      }
    }
    if (!entityId) throw new EditorialError("CONFLICT");
    if (input.companyReferences !== undefined) {
      for (const reference of input.companyReferences) {
        const [company] = await tx
          .select({ id: companies.id })
          .from(companies)
          .where(eq(companies.id, reference.companyId))
          .for("share");
        if (!company) throw new EditorialError("NOT_FOUND");
      }
      await tx
        .delete(companyQuestions)
        .where(eq(companyQuestions.questionId, entityId));
      if (input.companyReferences.length)
        await tx.insert(companyQuestions).values(
          input.companyReferences.map((r) => ({
            ...r,
            questionId: entityId as string,
          })),
        );
    }
    const verifiedAt =
      input.aggregate === "company" && input.data
        ? new Date((input.data as CompanyData).verifiedAt)
        : null;
    await tx.insert(editorialAuditEvents).values({
      actorUserId: input.actorId,
      aggregate: input.aggregate,
      entityId,
      action: input.action,
      reason: input.reason,
      idempotencyKey: key,
      requestHash,
      verifiedAt,
    });
    return { id: entityId, replayed: false };
  });
}

function companyValues(
  data: CompanyData,
  policyEvidence?: z.infer<typeof policyEvidenceSchema>,
) {
  return {
    ...(policyEvidence === undefined ? {} : { policyEvidence }),
    slug: data.slug,
    name: data.name,
    logo: data.logo,
    interviewProcess: data.interviewProcess,
    allowsAI: data.allowsAI,
    aiPolicyNotes: data.aiPolicyNotes,
    policySourceUrl: data.sourceUrl,
    sourcePublishedAt: new Date(`${data.sourcePublishedAt}T00:00:00.000Z`),
    verifiedAt: new Date(`${data.verifiedAt}T00:00:00.000Z`),
    verifiedBy: data.verifiedBy,
    verificationStatus: data.verificationStatus,
    policyStaleDays: data.policyStaleDays,
    salaries: data.salaries,
    status: data.status,
    searchText: data.interviewProcess
      .map((round) => `${round.name} ${round.format}`)
      .join(" "),
  };
}
function questionValues(data: QuestionData) {
  return {
    slug: data.slug,
    title: data.title,
    body: data.body,
    topicId: data.topicId,
    patternId: data.patternId,
    difficulty: data.difficulty,
    externalUrl: data.externalUrl,
    source: data.source,
    license: data.license,
    sourceRepo: data.sourceRepo,
    sourceCommit: data.sourceCommit,
    lastSynced: data.lastSynced ? new Date(data.lastSynced) : null,
    attribution: data.attribution,
    listMemberships: data.listMemberships,
    status: data.status,
    searchText: `${data.topicId} ${data.patternId} ${data.difficulty} ${data.listMemberships.join(" ")}`,
  };
}
