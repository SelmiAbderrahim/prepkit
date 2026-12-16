import "server-only";

import { createHash } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";

import {
  FLASHCARD_MERGE_MAX,
  FLASHCARD_PROGRESS_MAX,
  type FlashcardGuestEntry,
  type FlashcardStatus,
} from "@/lib/prepkit/flashcards";
import type { DB } from "@/server/db/client";
import {
  flashcardProgress,
  memberRetentionAuditEvents,
  originalQuestions,
} from "@/server/db/schema";

/**
 * Prompt 68: a member's flashcard marks on PrepKit-written practice
 * questions. Self-assessment only, free for every member (no access gate):
 * the question, the mark, a count and when. Every query is scoped to the
 * session user; only approved PrepKit-written questions can be marked.
 * Catalog questions (`prepkit_questions`) are never cards.
 */
export class FlashcardError extends Error {
  constructor(readonly code: "BAD_REQUEST" | "NOT_FOUND" | "CONFLICT") {
    super(code);
  }
}

export type FlashcardRow = {
  slug: string;
  status: FlashcardStatus;
  reviewCount: number;
  version: number;
  updatedAt: string;
};

const columns = {
  slug: originalQuestions.slug,
  status: flashcardProgress.status,
  reviewCount: flashcardProgress.reviewCount,
  version: flashcardProgress.version,
  updatedAt: flashcardProgress.updatedAt,
  lastRequestId: flashcardProgress.lastRequestId,
};

function row(value: {
  slug: string;
  status: string;
  reviewCount: number;
  version: number;
  updatedAt: Date;
}): FlashcardRow {
  return {
    slug: value.slug,
    status: value.status as FlashcardStatus,
    reviewCount: value.reviewCount,
    version: value.version,
    updatedAt: value.updatedAt.toISOString(),
  };
}

/** The caller's own marks for up to 60 question slugs. */
export async function flashcardProgressFor(
  db: DB,
  userId: string,
  slugs: readonly string[],
): Promise<FlashcardRow[]> {
  const unique = [...new Set(slugs)];
  if (unique.length > FLASHCARD_PROGRESS_MAX)
    throw new FlashcardError("BAD_REQUEST");
  if (!unique.length) return [];
  const rows = await db
    .select(columns)
    .from(flashcardProgress)
    .innerJoin(
      originalQuestions,
      eq(originalQuestions.id, flashcardProgress.questionId),
    )
    .where(
      and(
        eq(flashcardProgress.userId, userId),
        inArray(originalQuestions.slug, unique),
        eq(originalQuestions.status, "approved"),
      ),
    )
    .orderBy(originalQuestions.slug);
  return rows.map(row);
}

async function approvedQuestionIds(db: DB, slugs: readonly string[]) {
  if (!slugs.length) return new Map<string, string>();
  const rows = await db
    .select({ id: originalQuestions.id, slug: originalQuestions.slug })
    .from(originalQuestions)
    .where(
      and(
        inArray(originalQuestions.slug, [...slugs]),
        eq(originalQuestions.status, "approved"),
      ),
    );
  return new Map(rows.map((item) => [item.slug, item.id]));
}

/**
 * Marks one card "known" or "review" with the version the caller last saw.
 * A retried request (same request id as the last accepted mark) returns the
 * stored row and changes nothing; any other stale version is a conflict.
 */
export async function markFlashcard(
  db: DB,
  userId: string,
  input: {
    slug: string;
    status: FlashcardStatus;
    expectedVersion: number;
    requestId: string;
  },
): Promise<FlashcardRow> {
  return db.transaction(async (tx) => {
    const ids = await approvedQuestionIds(tx as unknown as DB, [input.slug]);
    const questionId = ids.get(input.slug);
    if (!questionId) throw new FlashcardError("NOT_FOUND");
    const [current] = await tx
      .select({
        status: flashcardProgress.status,
        reviewCount: flashcardProgress.reviewCount,
        version: flashcardProgress.version,
        updatedAt: flashcardProgress.updatedAt,
        lastRequestId: flashcardProgress.lastRequestId,
      })
      .from(flashcardProgress)
      .where(
        and(
          eq(flashcardProgress.userId, userId),
          eq(flashcardProgress.questionId, questionId),
        ),
      )
      .for("update");
    if (current && current.lastRequestId === input.requestId)
      return row({ slug: input.slug, ...current });
    const version = current?.version ?? 0;
    if (version !== input.expectedVersion) throw new FlashcardError("CONFLICT");
    const now = new Date();
    const [saved] = current
      ? await tx
          .update(flashcardProgress)
          .set({
            status: input.status,
            reviewCount: sql`${flashcardProgress.reviewCount} + 1`,
            version: version + 1,
            lastRequestId: input.requestId,
            updatedAt: now,
          })
          .where(
            and(
              eq(flashcardProgress.userId, userId),
              eq(flashcardProgress.questionId, questionId),
              eq(flashcardProgress.version, version),
            ),
          )
          .returning()
      : await tx
          .insert(flashcardProgress)
          .values({
            userId,
            questionId,
            status: input.status,
            reviewCount: 1,
            version: 1,
            lastRequestId: input.requestId,
            updatedAt: now,
          })
          .onConflictDoNothing()
          .returning();
    // A concurrent first mark from another tab won the insert.
    if (!saved) throw new FlashcardError("CONFLICT");
    return row({ slug: input.slug, ...saved });
  });
}

export type FlashcardMergeResult = {
  /** Cards written from this device (new, or newer than the account). */
  merged: number;
  /** Cards the account already had at the same or a newer time. */
  kept: number;
  /** Unknown or unapproved question slugs, never written. */
  skipped: number;
};

/**
 * Adds marks kept in this browser to the account, all or nothing. Per card
 * the newer `updatedAt` wins; review counts keep the larger value. Replays
 * by request id through the member retention audit (the guest-merge
 * pattern): the same payload returns the recorded result, a different
 * payload under the same id is a conflict.
 */
export async function mergeGuestFlashcards(
  db: DB,
  userId: string,
  requestId: string,
  entries: readonly FlashcardGuestEntry[],
  now = new Date(),
): Promise<FlashcardMergeResult> {
  if (entries.length > FLASHCARD_MERGE_MAX)
    throw new FlashcardError("BAD_REQUEST");
  const requestHash = createHash("sha256")
    .update(
      JSON.stringify(
        [...entries]
          .map((entry) => [
            entry.slug,
            entry.status,
            entry.reviewCount,
            entry.updatedAt,
          ])
          .sort(),
      ),
    )
    .digest("hex");
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`flashcard-merge:${userId}`}))`,
    );
    const [prior] = await tx
      .select()
      .from(memberRetentionAuditEvents)
      .where(
        and(
          eq(memberRetentionAuditEvents.userId, userId),
          eq(memberRetentionAuditEvents.eventType, "flashcard_merge"),
          eq(memberRetentionAuditEvents.requestId, requestId),
        ),
      );
    if (prior) {
      if (prior.payload.requestHash !== requestHash)
        throw new FlashcardError("CONFLICT");
      return prior.payload.result as FlashcardMergeResult;
    }
    // One entry per slug: the newest from this device.
    const bySlug = new Map<string, FlashcardGuestEntry>();
    for (const entry of entries) {
      const seen = bySlug.get(entry.slug);
      if (!seen || entry.updatedAt > seen.updatedAt)
        bySlug.set(entry.slug, entry);
    }
    const ids = await approvedQuestionIds(tx as unknown as DB, [
      ...bySlug.keys(),
    ]);
    const skipped = [...bySlug.keys()].filter((slug) => !ids.has(slug)).length;
    const existing = ids.size
      ? await tx
          .select()
          .from(flashcardProgress)
          .where(
            and(
              eq(flashcardProgress.userId, userId),
              inArray(flashcardProgress.questionId, [...ids.values()]),
            ),
          )
          .for("update")
      : [];
    const stored = new Map(existing.map((item) => [item.questionId, item]));
    let merged = 0;
    let kept = 0;
    for (const [slug, entry] of bySlug) {
      const questionId = ids.get(slug);
      if (!questionId) continue;
      // A clock ahead of the server never wins over a later real mark.
      const at = new Date(
        Math.min(new Date(entry.updatedAt).getTime(), now.getTime()),
      );
      const current = stored.get(questionId);
      if (!current) {
        await tx.insert(flashcardProgress).values({
          userId,
          questionId,
          status: entry.status,
          reviewCount: entry.reviewCount,
          version: 1,
          updatedAt: at,
        });
        merged += 1;
      } else if (at.getTime() > current.updatedAt.getTime()) {
        await tx
          .update(flashcardProgress)
          .set({
            status: entry.status,
            reviewCount: Math.max(current.reviewCount, entry.reviewCount),
            version: current.version + 1,
            updatedAt: at,
          })
          .where(
            and(
              eq(flashcardProgress.userId, userId),
              eq(flashcardProgress.questionId, questionId),
            ),
          );
        merged += 1;
      } else kept += 1;
    }
    const result: FlashcardMergeResult = { merged, kept, skipped };
    await tx.insert(memberRetentionAuditEvents).values({
      userId,
      eventType: "flashcard_merge",
      requestId,
      payload: { requestHash, result },
    });
    return result;
  });
}
