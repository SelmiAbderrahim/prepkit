import "server-only";

import { eq, sql } from "drizzle-orm";

import { LIVE_GUIDE_IDS, type LiveGuideId } from "@/lib/prepkit/guide/ids";
import type { db as appDb } from "@/server/db/client";
import { memberPreferences } from "@/server/db/schema";

/**
 * Prompt 71 P7.1: the member's two guide preferences on
 * `prepkit_member_preferences` (ported from Pulsy's engagement router). The
 * row may not exist yet: reads fall back to the column defaults, writes
 * upsert. `guides_completed` is append-only and deduplicated, and only ever
 * holds ids of `LIVE_GUIDE_IDS` (the router validates them first).
 */
type Db = typeof appDb;

export type GuidePreferences = {
  guideLauncher: boolean;
  guidesCompleted: LiveGuideId[];
};

/** Keep only live ids, in the registry's order: a retired id is never shown. */
export function knownGuideIds(values: readonly unknown[]): LiveGuideId[] {
  return LIVE_GUIDE_IDS.filter((id) => values.includes(id));
}

export async function readGuidePreferences(
  db: Db,
  userId: string,
): Promise<GuidePreferences> {
  const [row] = await db
    .select({
      guideLauncher: memberPreferences.guideLauncher,
      guidesCompleted: memberPreferences.guidesCompleted,
    })
    .from(memberPreferences)
    .where(eq(memberPreferences.userId, userId))
    .limit(1);
  return {
    guideLauncher: row?.guideLauncher ?? true,
    guidesCompleted: knownGuideIds(row?.guidesCompleted ?? []),
  };
}

export async function setGuideLauncher(
  db: Db,
  userId: string,
  enabled: boolean,
): Promise<GuidePreferences> {
  await db
    .insert(memberPreferences)
    .values({ userId, guideLauncher: enabled })
    .onConflictDoUpdate({
      target: memberPreferences.userId,
      set: { guideLauncher: enabled, updatedAt: sql`now()` },
    });
  return readGuidePreferences(db, userId);
}

/**
 * Records a finished guide once. A repeat (a retried request, a second run)
 * changes nothing: the id is appended only when it is not there yet.
 */
export async function completeGuide(
  db: Db,
  userId: string,
  guide: LiveGuideId,
): Promise<GuidePreferences> {
  await db
    .insert(memberPreferences)
    .values({ userId, guidesCompleted: [guide] })
    .onConflictDoUpdate({
      target: memberPreferences.userId,
      set: {
        guidesCompleted: sql`case when ${guide}::text = any(${memberPreferences.guidesCompleted}) then ${memberPreferences.guidesCompleted} else array_append(${memberPreferences.guidesCompleted}, ${guide}::text) end`,
      },
    });
  return readGuidePreferences(db, userId);
}
