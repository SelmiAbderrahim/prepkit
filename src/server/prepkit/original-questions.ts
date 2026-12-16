import "server-only";

import { and, asc, count, eq, inArray, max, ne, or, sql } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { cache } from "react";

import {
  ORIGINAL_QUESTION_MAX_PAGE,
  ORIGINAL_QUESTION_PAGE_SIZE,
  ORIGINAL_QUESTION_RELATED_LIMIT,
  type OriginalQuestionFilters,
} from "@/lib/prepkit/original-question-index";
import type {
  OriginalQuestion,
  OriginalQuestionCopy,
  OriginalQuestionKind,
} from "@/lib/prepkit/original-questions";
import { type DB, db } from "@/server/db/client";
import { originalQuestions } from "@/server/db/schema";

import { originalQuestionBySlug } from "./original-question-record";

/**
 * Public read model for PrepKit original practice questions (content-depth
 * program, 2026-12-09). Approved rows only: pending and retired rows are
 * invisible to every reader here. Rows are global editorial records with no
 * member ownership, so no user scoping applies; nothing here reads member
 * data. Dates leave as ISO strings so the values survive the data cache.
 */
export const ORIGINAL_QUESTION_CACHE_TAG = "prepkit:original-questions";
export const ORIGINAL_QUESTION_REVALIDATE = 60;

// Prompt 64 P1-1: the plain reader lives in its own module, free of the
// Next.js data cache, so the seed CLI and the practice handoff can use it.
export {
  type PublicOriginalQuestion,
  originalQuestionBySlug,
} from "./original-question-record";

export type OriginalQuestionSummary = {
  id: string;
  slug: string;
  kind: OriginalQuestionKind;
  topicId: string;
  patternId: string | null;
  languageId: string | null;
  difficulty: OriginalQuestion["difficulty"];
  /** Title per locale, from the reviewed copies. */
  titles: Record<string, string>;
  reviewedAt: string;
  updatedAt: string;
};

const approved = eq(originalQuestions.status, "approved");
// Keep the outer qualifier: Drizzle strips column qualifiers in scalar
// selections, and the subquery's own `jsonb_each` columns must not shadow it.
const titlesSql = sql<
  Record<string, string>
>`(select coalesce(jsonb_object_agg(c.key, c.value->>'title'), '{}'::jsonb) from jsonb_each("prepkit_original_questions"."copies") c)`;
const summaryColumns = {
  id: originalQuestions.id,
  slug: originalQuestions.slug,
  kind: originalQuestions.kind,
  topicId: originalQuestions.topicId,
  patternId: originalQuestions.patternId,
  languageId: originalQuestions.languageId,
  difficulty: originalQuestions.difficulty,
  titles: titlesSql,
  reviewedAt: originalQuestions.reviewedAt,
  updatedAt: originalQuestions.updatedAt,
};
type SummaryRow = {
  id: string;
  slug: string;
  kind: string;
  topicId: string;
  patternId: string | null;
  languageId: string | null;
  difficulty: string;
  titles: Record<string, string>;
  reviewedAt: Date;
  updatedAt: Date;
};
function summary(row: SummaryRow): OriginalQuestionSummary {
  return {
    ...row,
    kind: row.kind as OriginalQuestionKind,
    difficulty: row.difficulty as OriginalQuestion["difficulty"],
    reviewedAt: row.reviewedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Approved summaries for the given slugs, in the given order. */
export async function originalQuestionsBySlugs(
  database: DB,
  slugs: readonly string[],
): Promise<OriginalQuestionSummary[]> {
  const unique = [...new Set(slugs)];
  if (!unique.length) return [];
  const rows = await database
    .select(summaryColumns)
    .from(originalQuestions)
    .where(and(inArray(originalQuestions.slug, unique), approved));
  const bySlug = new Map(rows.map((row) => [row.slug, summary(row)]));
  return unique.flatMap((slug) => {
    const value = bySlug.get(slug);
    return value ? [value] : [];
  });
}

function filterWhere(filters: OriginalQuestionFilters) {
  return and(
    approved,
    filters.topic ? eq(originalQuestions.topicId, filters.topic) : undefined,
    filters.language
      ? eq(originalQuestions.languageId, filters.language)
      : undefined,
    filters.kind ? eq(originalQuestions.kind, filters.kind) : undefined,
    filters.difficulty
      ? eq(originalQuestions.difficulty, filters.difficulty)
      : undefined,
  );
}

/**
 * Paginated approved list, ordered by topic, then language (general
 * questions first), then slug, so a page groups by topic and language.
 */
export async function originalQuestionList(
  database: DB,
  input: OriginalQuestionFilters & { page?: number; pageSize?: number },
) {
  const { page: rawPage, pageSize: rawSize, ...filters } = input;
  const pageSize = Math.min(
    Math.max(1, Math.trunc(rawSize ?? ORIGINAL_QUESTION_PAGE_SIZE)),
    ORIGINAL_QUESTION_PAGE_SIZE,
  );
  const page = Math.min(
    Math.max(1, Math.trunc(rawPage ?? 1)),
    ORIGINAL_QUESTION_MAX_PAGE,
  );
  const where = filterWhere(filters);
  const [totalRow] = await database
    .select({ value: count() })
    .from(originalQuestions)
    .where(where);
  const total = Number(totalRow?.value ?? 0);
  const rows = await database
    .select(summaryColumns)
    .from(originalQuestions)
    .where(where)
    .orderBy(
      asc(originalQuestions.topicId),
      sql`${originalQuestions.languageId} asc nulls first`,
      asc(originalQuestions.slug),
    )
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return {
    items: rows.map(summary),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export type OriginalQuestionCard = {
  slug: string;
  kind: OriginalQuestionKind;
  topicId: string;
  languageId: string | null;
  difficulty: OriginalQuestion["difficulty"];
  snippet: OriginalQuestion["snippet"];
  /** Reviewed copies per locale (the page passes on one). */
  copies: Record<string, OriginalQuestionCopy>;
};

/**
 * Prompt 68: one flashcard deck of approved PrepKit-written questions, in
 * the index's fixed order (topic, then language with general questions
 * first, then slug), `size` cards from `page`. Catalog questions
 * (`prepkit_questions`) are never cards.
 */
export async function originalQuestionDeck(
  database: DB,
  input: OriginalQuestionFilters & { page?: number; size: number },
) {
  const { page: rawPage, size, ...filters } = input;
  const page = Math.min(
    Math.max(1, Math.trunc(rawPage ?? 1)),
    ORIGINAL_QUESTION_MAX_PAGE,
  );
  const where = filterWhere(filters);
  const [totalRow] = await database
    .select({ value: count() })
    .from(originalQuestions)
    .where(where);
  const total = Number(totalRow?.value ?? 0);
  const rows = await database
    .select({
      slug: originalQuestions.slug,
      kind: originalQuestions.kind,
      topicId: originalQuestions.topicId,
      languageId: originalQuestions.languageId,
      difficulty: originalQuestions.difficulty,
      snippet: originalQuestions.snippet,
      copies: originalQuestions.copies,
    })
    .from(originalQuestions)
    .where(where)
    .orderBy(
      asc(originalQuestions.topicId),
      sql`${originalQuestions.languageId} asc nulls first`,
      asc(originalQuestions.slug),
    )
    .limit(size)
    .offset((page - 1) * size);
  return {
    cards: rows.map(
      (row): OriginalQuestionCard => ({
        slug: row.slug,
        kind: row.kind as OriginalQuestionKind,
        topicId: row.topicId,
        languageId: row.languageId,
        difficulty: row.difficulty as OriginalQuestion["difficulty"],
        snippet: (row.snippet ?? null) as OriginalQuestion["snippet"],
        copies: row.copies as Record<string, OriginalQuestionCopy>,
      }),
    ),
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / size)),
  };
}

/** Approved counts per facet value, plus the latest change. */
export async function originalQuestionFacets(database: DB) {
  const facet = async (
    column:
      | typeof originalQuestions.topicId
      | typeof originalQuestions.languageId
      | typeof originalQuestions.kind
      | typeof originalQuestions.difficulty,
  ) =>
    (
      await database
        .select({ id: column, count: count() })
        .from(originalQuestions)
        .where(and(approved, sql`${column} is not null`))
        .groupBy(column)
        .orderBy(asc(column))
    ).map((row) => ({ id: row.id as string, count: Number(row.count) }));
  const [totals] = await database
    .select({
      total: count(),
      updatedAt: max(originalQuestions.updatedAt),
      reviewedAt: max(originalQuestions.reviewedAt),
    })
    .from(originalQuestions)
    .where(approved);
  const latest = [totals?.updatedAt, totals?.reviewedAt]
    .filter((value): value is Date => value instanceof Date)
    .map((value) => value.getTime());
  return {
    total: Number(totals?.total ?? 0),
    updatedAt: latest.length
      ? new Date(Math.max(...latest)).toISOString()
      : null,
    topics: await facet(originalQuestions.topicId),
    languages: await facet(originalQuestions.languageId),
    kinds: await facet(originalQuestions.kind),
    difficulties: await facet(originalQuestions.difficulty),
  };
}
export type OriginalQuestionFacets = Awaited<
  ReturnType<typeof originalQuestionFacets>
>;

/** Approved questions on a topic, in slug order. */
export async function originalQuestionsByTopic(
  database: DB,
  topicId: string,
  limit = ORIGINAL_QUESTION_PAGE_SIZE,
) {
  return (
    await database
      .select(summaryColumns)
      .from(originalQuestions)
      .where(and(approved, eq(originalQuestions.topicId, topicId)))
      .orderBy(asc(originalQuestions.slug))
      .limit(limit)
  ).map(summary);
}

/** Approved questions for a language, in slug order. */
export async function originalQuestionsByLanguage(
  database: DB,
  languageId: string,
  limit = ORIGINAL_QUESTION_PAGE_SIZE,
) {
  return (
    await database
      .select(summaryColumns)
      .from(originalQuestions)
      .where(and(approved, eq(originalQuestions.languageId, languageId)))
      .orderBy(asc(originalQuestions.slug))
      .limit(limit)
  ).map(summary);
}

/**
 * Up to six approved questions sharing the topic or language. Questions that
 * share both come first, then same language, then same topic.
 */
export async function relatedOriginalQuestions(
  database: DB,
  question: { slug: string; topicId: string; languageId: string | null },
  limit = ORIGINAL_QUESTION_RELATED_LIMIT,
) {
  const sameTopic = eq(originalQuestions.topicId, question.topicId);
  const sameLanguage = question.languageId
    ? eq(originalQuestions.languageId, question.languageId)
    : undefined;
  return (
    await database
      .select(summaryColumns)
      .from(originalQuestions)
      .where(
        and(
          approved,
          ne(originalQuestions.slug, question.slug),
          sameLanguage ? or(sameTopic, sameLanguage) : sameTopic,
        ),
      )
      .orderBy(
        sql`(case when ${originalQuestions.topicId} = ${question.topicId} then 0 else 1 end) + (case when ${originalQuestions.languageId} is not distinct from ${question.languageId} then 0 else 2 end)`,
        asc(originalQuestions.slug),
      )
      .limit(limit)
  ).map(summary);
}

/** Every approved question for discovery (sitemap, llms.txt, IndexNow). */
export async function originalQuestionDiscovery(database: DB) {
  return (
    await database
      .select(summaryColumns)
      .from(originalQuestions)
      .where(approved)
      .orderBy(asc(originalQuestions.slug))
  ).map(summary);
}

// ── Cached public paths ────────────────────────────────────────────────────
// Same pattern as `directory-pages.ts`: the data cache is keyed by a
// publication fingerprint, so an import from the CLI (which cannot call
// `revalidateTag`) still yields a new key on the next request.

const originalQuestionRevision = cache(async () => {
  const [row] = await db.execute<{ value: string }>(
    sql`select md5(coalesce(string_agg(id::text || status || version::text, ',' order by id), '')) as value from prepkit_original_questions`,
  );
  if (!row) throw new Error("Missing original question revision");
  return row.value;
});

const cachedQuestion = unstable_cache(
  async (slug: string, _revision: string) => originalQuestionBySlug(db, slug),
  ["prepkit:original-questions:detail:v1"],
  {
    revalidate: ORIGINAL_QUESTION_REVALIDATE,
    tags: [ORIGINAL_QUESTION_CACHE_TAG],
  },
);
export const readOriginalQuestion = cache(async (slug: string) =>
  cachedQuestion(slug, await originalQuestionRevision()),
);

const cachedList = unstable_cache(
  async (key: string, _revision: string) =>
    originalQuestionList(
      db,
      JSON.parse(key) as OriginalQuestionFilters & { page?: number },
    ),
  ["prepkit:original-questions:list:v1"],
  {
    revalidate: ORIGINAL_QUESTION_REVALIDATE,
    tags: [ORIGINAL_QUESTION_CACHE_TAG],
  },
);
export const readOriginalQuestionList = cache(
  async (input: OriginalQuestionFilters & { page?: number }) =>
    cachedList(
      JSON.stringify({
        topic: input.topic,
        language: input.language,
        kind: input.kind,
        difficulty: input.difficulty,
        page: input.page ?? 1,
      }),
      await originalQuestionRevision(),
    ),
);

const cachedDeck = unstable_cache(
  async (key: string, _revision: string) =>
    originalQuestionDeck(
      db,
      JSON.parse(key) as OriginalQuestionFilters & {
        page?: number;
        size: number;
      },
    ),
  ["prepkit:original-questions:deck:v1"],
  {
    revalidate: ORIGINAL_QUESTION_REVALIDATE,
    tags: [ORIGINAL_QUESTION_CACHE_TAG],
  },
);
/** Prompt 68: a cached flashcard deck, keyed by the publication revision. */
export const readOriginalQuestionDeck = cache(
  async (input: OriginalQuestionFilters & { page?: number; size: number }) =>
    cachedDeck(
      JSON.stringify({
        topic: input.topic,
        language: input.language,
        kind: input.kind,
        difficulty: input.difficulty,
        page: input.page ?? 1,
        size: input.size,
      }),
      await originalQuestionRevision(),
    ),
);

const cachedFacets = unstable_cache(
  async (_revision: string) => originalQuestionFacets(db),
  ["prepkit:original-questions:facets:v1"],
  {
    revalidate: ORIGINAL_QUESTION_REVALIDATE,
    tags: [ORIGINAL_QUESTION_CACHE_TAG],
  },
);
export const readOriginalQuestionFacets = cache(async () =>
  cachedFacets(await originalQuestionRevision()),
);

const cachedRelated = unstable_cache(
  async (
    slug: string,
    topicId: string,
    languageId: string | null,
    _revision: string,
  ) => relatedOriginalQuestions(db, { slug, topicId, languageId }),
  ["prepkit:original-questions:related:v1"],
  {
    revalidate: ORIGINAL_QUESTION_REVALIDATE,
    tags: [ORIGINAL_QUESTION_CACHE_TAG],
  },
);
export const readRelatedOriginalQuestions = cache(
  async (question: {
    slug: string;
    topicId: string;
    languageId: string | null;
  }) =>
    cachedRelated(
      question.slug,
      question.topicId,
      question.languageId,
      await originalQuestionRevision(),
    ),
);

const cachedDiscovery = unstable_cache(
  async (_revision: string) => originalQuestionDiscovery(db),
  ["prepkit:original-questions:discovery:v1"],
  {
    revalidate: ORIGINAL_QUESTION_REVALIDATE,
    tags: [ORIGINAL_QUESTION_CACHE_TAG],
  },
);
export const readOriginalQuestionDiscovery = cache(async () =>
  cachedDiscovery(await originalQuestionRevision()),
);
