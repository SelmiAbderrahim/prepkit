import "server-only";

import { and, eq, sql } from "drizzle-orm";

import type { ItemReportInput } from "@/lib/prepkit/item-report-input";
import type { FavoriteTargetType } from "@/lib/prepkit/roadmaps";
import type { DB } from "@/server/db/client";
import {
  companies,
  favorites,
  itemReports,
  listingUpvotes,
  listings,
  questions,
  roadmaps,
} from "@/server/db/schema";

/**
 * Member interactions on public detail pages (prompt 33): favorite state,
 * listing upvotes, and reports or suggested edits. Every read and write is
 * scoped to the session user supplied by the router; no input carries a
 * user id.
 */
export class MemberActionError extends Error {
  constructor(readonly code: "NOT_FOUND" | "CONFLICT") {
    super(code);
  }
}

async function assertApprovedTarget(
  db: DB,
  targetType: FavoriteTargetType,
  targetId: string,
) {
  const table = {
    listing: listings,
    company: companies,
    question: questions,
    roadmap: roadmaps,
  }[targetType];
  const [target] = await db
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.id, targetId), eq(table.status, "approved")))
    .limit(1);
  if (!target) throw new MemberActionError("NOT_FOUND");
}

export async function favoriteState(
  db: DB,
  userId: string,
  input: { targetType: FavoriteTargetType; targetId: string },
) {
  const [row] = await db
    .select({ targetId: favorites.targetId })
    .from(favorites)
    .where(
      and(
        eq(favorites.userId, userId),
        eq(favorites.targetType, input.targetType),
        eq(favorites.targetId, input.targetId),
      ),
    )
    .limit(1);
  return { favorite: Boolean(row) };
}

export async function upvoteState(db: DB, userId: string, listingId: string) {
  const [listing] = await db
    .select({ upvotes: listings.upvotes })
    .from(listings)
    .where(and(eq(listings.id, listingId), eq(listings.status, "approved")))
    .limit(1);
  if (!listing) throw new MemberActionError("NOT_FOUND");
  const [vote] = await db
    .select({ listingId: listingUpvotes.listingId })
    .from(listingUpvotes)
    .where(
      and(
        eq(listingUpvotes.userId, userId),
        eq(listingUpvotes.listingId, listingId),
      ),
    )
    .limit(1);
  return { upvoted: Boolean(vote), upvotes: listing.upvotes };
}

/**
 * Explicit desired state, so a retried request cannot count twice. The
 * counter moves only when the member's vote row actually changes, inside
 * one transaction holding the listing row lock.
 */
export async function setUpvote(
  db: DB,
  userId: string,
  input: { listingId: string; upvoted: boolean },
) {
  return db.transaction(async (tx) => {
    const [listing] = await tx
      .select({ id: listings.id, upvotes: listings.upvotes })
      .from(listings)
      .where(
        and(eq(listings.id, input.listingId), eq(listings.status, "approved")),
      )
      .for("update");
    if (!listing) throw new MemberActionError("NOT_FOUND");
    const changed = input.upvoted
      ? await tx
          .insert(listingUpvotes)
          .values({ userId, listingId: listing.id })
          .onConflictDoNothing()
          .returning({ listingId: listingUpvotes.listingId })
      : await tx
          .delete(listingUpvotes)
          .where(
            and(
              eq(listingUpvotes.userId, userId),
              eq(listingUpvotes.listingId, listing.id),
            ),
          )
          .returning({ listingId: listingUpvotes.listingId });
    if (changed.length === 0)
      return { upvoted: input.upvoted, upvotes: listing.upvotes };
    const [updated] = await tx
      .update(listings)
      .set({
        upvotes: sql`greatest(${listings.upvotes} + ${input.upvoted ? 1 : -1}, 0)`,
      })
      .where(eq(listings.id, listing.id))
      .returning({ upvotes: listings.upvotes });
    return {
      upvoted: input.upvoted,
      upvotes: updated?.upvotes ?? listing.upvotes,
    };
  });
}

/**
 * Record one report. Replaying the same request ID returns the stored
 * report; reusing it for different content conflicts.
 */
export async function createItemReport(
  db: DB,
  userId: string,
  input: ItemReportInput,
) {
  await assertApprovedTarget(db, input.targetType, input.targetId);
  const [inserted] = await db
    .insert(itemReports)
    .values({
      userId,
      targetType: input.targetType,
      targetId: input.targetId,
      reason: input.reason,
      details: input.details,
      locale: input.locale,
      requestId: input.requestId,
    })
    .onConflictDoNothing()
    .returning({ id: itemReports.id, status: itemReports.status });
  if (inserted) return { id: inserted.id, status: inserted.status };
  const [existing] = await db
    .select()
    .from(itemReports)
    .where(
      and(
        eq(itemReports.userId, userId),
        eq(itemReports.requestId, input.requestId),
      ),
    )
    .limit(1);
  if (
    !existing ||
    existing.targetType !== input.targetType ||
    existing.targetId !== input.targetId ||
    existing.reason !== input.reason ||
    existing.details !== input.details
  )
    throw new MemberActionError("CONFLICT");
  return { id: existing.id, status: existing.status };
}
