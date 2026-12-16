import "server-only";

import { and, eq, ne } from "drizzle-orm";

import { featureFlags } from "@/lib/prepkit/features";
import { absoluteSiteUrl } from "@/lib/seo/site";
import type { DB } from "@/server/db/client";
import { memberPreferences, users } from "@/server/db/schema";
import { renderDrillReminder } from "@/server/email/templates/drill-reminder";

import { drillOverview } from "./drills";
import {
  type DueNotification,
  type NotificationSource,
  memberLocale,
} from "./notifications";

/** UTC weekdays of the three-times-a-week setting: Monday, Wednesday, Friday. */
export const THREE_WEEKLY_DAYS = [1, 3, 5] as const;

/**
 * Drill reminders (prompt 67 W.7): members who opted in and
 * have at least one drill due today. One item per member
 * per UTC day (`drill:<day>`), so the delivery ledger sends at most one a day.
 */
export const drillReminderSource: NotificationSource = {
  category: "drill_reminder",
  async collect(db: DB, { now, limit }) {
    if (!featureFlags().weaknessLoop) return [];
    const today = now.toISOString().slice(0, 10);
    const weekday = now.getUTCDay();
    const rows = await db
      .select({
        userId: memberPreferences.userId,
        setting: memberPreferences.drillReminders,
        locale: memberPreferences.locale,
        email: users.email,
      })
      .from(memberPreferences)
      .innerJoin(users, eq(users.id, memberPreferences.userId))
      .where(
        and(
          ne(memberPreferences.drillReminders, "off"),
          eq(users.emailVerified, true),
        ),
      )
      .limit(limit);
    const due: DueNotification[] = [];
    for (const row of rows) {
      if (
        row.setting === "three_weekly" &&
        !(THREE_WEEKLY_DAYS as readonly number[]).includes(weekday)
      )
        continue;
      const overview = await drillOverview(db, row.userId, now);
      if (overview.dueCount === 0) continue;
      const dimensions = [
        ...new Set(
          overview.all
            .filter((item) =>
              overview.queue.some((queued) => queued.id === item.id),
            )
            .map((item) => item.dimension),
        ),
      ];
      const locale = memberLocale(row.locale);
      const count = overview.dueCount;
      due.push({
        userId: row.userId,
        email: row.email,
        locale,
        category: "drill_reminder",
        itemKey: `drill:${today}`,
        render: (links) =>
          renderDrillReminder({
            locale,
            due: count,
            dimensions,
            drillsUrl: absoluteSiteUrl(`/${locale}/member/drills`),
            settingsUrl: absoluteSiteUrl(`/${locale}/member/settings`),
            unsubscribeUrl: links.page,
          }),
      });
    }
    return due;
  },
};
