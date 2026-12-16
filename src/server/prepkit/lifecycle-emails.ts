import "server-only";

import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";

import { featureFlags } from "@/lib/prepkit/features";
import { CORE_DIMENSIONS } from "@/lib/prepkit/rubric";
import { absoluteSiteUrl } from "@/lib/seo/site";
import type { DB } from "@/server/db/client";
import { memberPreferences, rubricScores, users } from "@/server/db/schema";
import { renderFirstReport } from "@/server/email/templates/first-report";

import { drillOverview } from "./drills";
import {
  type DueNotification,
  type NotificationSource,
  memberLocale,
} from "./notifications";

/** The ledger key: one first-report email per member, ever. */
export const FIRST_REPORT_ITEM = "first-report";

/**
 * The weakest assessed core skill of the member's first graded report:
 * lowest score, ties by the core dimension order. Null without one.
 */
export async function firstReportWeakest(db: DB, userId: string) {
  const rows = await db
    .select({
      sessionId: rubricScores.sessionId,
      dimension: rubricScores.dimension,
      score: rubricScores.score,
      gradedAt: rubricScores.gradedAt,
    })
    .from(rubricScores)
    .where(
      and(
        eq(rubricScores.userId, userId),
        eq(rubricScores.status, "assessed"),
        isNotNull(rubricScores.score),
        inArray(rubricScores.dimension, [...CORE_DIMENSIONS]),
      ),
    )
    .orderBy(asc(rubricScores.gradedAt))
    .limit(50);
  const first = rows[0]?.sessionId;
  if (!first) return null;
  const order = CORE_DIMENSIONS as readonly string[];
  const report = rows
    .filter((row) => row.sessionId === first)
    .sort(
      (a, b) =>
        (a.score ?? 0) - (b.score ?? 0) ||
        order.indexOf(a.dimension) - order.indexOf(b.dimension),
    );
  return report[0]
    ? { dimension: report[0].dimension, score: report[0].score }
    : null;
}

/**
 * Prompt 67 M.5: after a member's first report, one email naming the
 * weakest skill and linking to the first drill. Only for members who turned
 * on tips about their practice (the lifecycle category) and verified their
 * email; the ledger key makes it once per member. It carries a skill name
 * and a score only: never a question, an answer or a quote.
 */
export const firstReportSource: NotificationSource = {
  category: "lifecycle",
  async collect(db: DB, { now, limit }) {
    if (!featureFlags().weaknessLoop) return [];
    const rows = await db
      .select({
        userId: memberPreferences.userId,
        locale: memberPreferences.locale,
        email: users.email,
      })
      .from(memberPreferences)
      .innerJoin(users, eq(users.id, memberPreferences.userId))
      .where(
        and(
          eq(memberPreferences.lifecycleEmails, true),
          eq(users.emailVerified, true),
        ),
      )
      .limit(limit);
    const due: DueNotification[] = [];
    for (const row of rows) {
      const weakest = await firstReportWeakest(db, row.userId);
      if (!weakest) continue;
      const overview = await drillOverview(db, row.userId, now);
      if (overview.openCount === 0) continue;
      const locale = memberLocale(row.locale);
      due.push({
        userId: row.userId,
        email: row.email,
        locale,
        category: "lifecycle",
        itemKey: FIRST_REPORT_ITEM,
        render: (links) =>
          renderFirstReport({
            locale,
            dimension: weakest.dimension,
            score: weakest.score ?? 0,
            drillUrl: absoluteSiteUrl(
              `/${locale}/member/drills/next?skill=${weakest.dimension}`,
            ),
            settingsUrl: absoluteSiteUrl(`/${locale}/member/settings`),
            unsubscribeUrl: links.page,
          }),
      });
    }
    return due;
  },
};
