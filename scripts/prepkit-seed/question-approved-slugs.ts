import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { editorialMutation } from "../../src/lib/prepkit/companies";
import type { DB } from "../../src/server/db/client";
import * as schema from "../../src/server/db/schema";
import { approveQuestionRow } from "./question-approvals";
import { catalogReview } from "./repository-catalog";

export const QUESTION_APPROVED_SLUGS_FILE =
  "data/prepkit-seed/question-approved-slugs.json";

const slugFile = z
  .object({
    version: z.literal(1),
    slugs: z
      .array(z.string().regex(/^[a-z0-9-]{1,80}$/))
      .min(1)
      .max(500)
      .refine((slugs) => new Set(slugs).size === slugs.length),
  })
  .strict();

/**
 * Approves reference questions that the public directory already publishes.
 *
 * Editors approved them by hand, because leetcode.com refuses the automated
 * link check that `catalog-import` relies on. A new database therefore holds
 * them as pending. Each row must come from an active derived record whose
 * content hash is the reviewed one, and must carry no question text. Any other
 * row stops the run before a write. Approved rows are left alone, so a rerun
 * changes nothing.
 */
export async function approveQuestionSlugs(
  db: DB,
  actorId: string,
  raw: unknown,
  manifest: unknown,
) {
  z.string().uuid().parse(actorId);
  const { slugs } = slugFile.parse(raw);
  const reviewed = new Map(
    catalogReview
      .parse(manifest)
      .entries.filter((entry) => entry.kind === "question")
      .map((entry) => [
        `${entry.sourceId}:${entry.sourceKey}`,
        entry.contentHash,
      ]),
  );
  return db.transaction(async (tx) => {
    const scoped = tx as unknown as DB;
    const pending: Array<typeof schema.questions.$inferSelect> = [];
    for (const slug of slugs) {
      const [found] = await tx
        .select({ row: schema.questions, derived: schema.derivedRecords })
        .from(schema.questions)
        .innerJoin(
          schema.derivedRecords,
          and(
            eq(schema.derivedRecords.entityId, schema.questions.id),
            eq(schema.derivedRecords.entityType, "question"),
            eq(schema.derivedRecords.state, "active"),
          ),
        )
        .where(eq(schema.questions.slug, slug));
      if (!found) throw new Error("question-slugs-missing");
      const { row, derived } = found;
      const key = `${derived.sourceRepo}:${derived.sourceKey}`;
      if (
        row.body !== null ||
        row.status === "retired" ||
        reviewed.get(key) !== derived.contentHash
      )
        throw new Error("question-slugs-review-required");
      if (row.status !== "approved") pending.push(row);
    }
    for (const row of pending)
      await approveQuestionRow(
        scoped,
        actorId,
        row,
        editorialMutation.parse({
          idempotencyKey: `question-slugs:v1:${row.id}:${row.version}`,
          reason:
            "Published in the PrepKit directory. Title, topic, difficulty and outbound link only; attribution and provenance match the reviewed manifest.",
        }),
      );
    return {
      total: slugs.length,
      approved: pending.length,
      alreadyApproved: slugs.length - pending.length,
    };
  });
}
