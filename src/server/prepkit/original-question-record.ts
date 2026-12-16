import "server-only";

import { and, eq } from "drizzle-orm";

import {
  type OriginalQuestion,
  type OriginalQuestionCopy,
  originalQuestion,
} from "@/lib/prepkit/original-questions";
import type { DB } from "@/server/db/client";
import { originalQuestions } from "@/server/db/schema";

/**
 * One approved PrepKit original question, read straight from PostgreSQL
 * with no Next.js cache, so non-request code (the seed CLI, the practice
 * handoff) can share it. `original-questions.ts` re-exports it.
 */
export type PublicOriginalQuestion = Omit<OriginalQuestion, "copies"> & {
  id: string;
  copies: Record<string, OriginalQuestionCopy>;
  license: string;
  version: number;
  updatedAt: string;
};

/** One approved question, revalidated against the contract; else `null`. */
export async function originalQuestionBySlug(
  database: DB,
  slug: string,
): Promise<PublicOriginalQuestion | null> {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 120)
    return null;
  const [row] = await database
    .select()
    .from(originalQuestions)
    .where(
      and(
        eq(originalQuestions.slug, slug),
        eq(originalQuestions.status, "approved"),
      ),
    )
    .limit(1);
  if (!row) return null;
  // Fail closed: a row that no longer satisfies the contract is not public.
  const parsed = originalQuestion.safeParse({
    slug: row.slug,
    kind: row.kind,
    topicId: row.topicId,
    patternId: row.patternId,
    languageId: row.languageId,
    roleIds: row.roleIds,
    difficulty: row.difficulty,
    // Prompt 67 A.3: optional; absent on questions written before it.
    ...(row.seniority ? { seniority: row.seniority } : {}),
    ...(row.rubricDimensions ? { rubricDimensions: row.rubricDimensions } : {}),
    snippet: row.snippet ?? null,
    copies: row.copies,
    reviewedAt: row.reviewedAt.toISOString(),
  });
  if (!parsed.success) return null;
  return {
    ...parsed.data,
    id: row.id,
    license: row.license,
    version: row.version,
    updatedAt: row.updatedAt.toISOString(),
  };
}
