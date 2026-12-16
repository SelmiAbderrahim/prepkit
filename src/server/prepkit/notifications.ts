import "server-only";

import { and, eq, inArray, lt, sql } from "drizzle-orm";

import { type Locale, defaultLocale, isLocale } from "@/lib/i18n/config";
import { DRILL_DAILY_CAP } from "@/lib/prepkit/access";
import type {
  DrillReminderSetting,
  NotificationCategory,
  NotificationPreferences,
  PolicyAlertSetting,
  UnsubscribeScope,
} from "@/lib/prepkit/notifications";
import { unsubscribeScopeFor } from "@/lib/prepkit/notifications";
import { absoluteSiteUrl } from "@/lib/seo/site";
import type { DB } from "@/server/db/client";
import { memberPreferences, notificationDeliveries } from "@/server/db/schema";
import { sendEmail } from "@/server/email";
import type { RenderedEmail } from "@/server/email/templates/layout";

import { signNotificationToken } from "./notification-tokens";

/**
 * Notification preferences, unsubscribe, and the delivery job (prompt 67).
 * Every category is off until the member opts in. The job claims a ledger
 * row before it sends, so one item reaches one member once.
 */

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  drillReminders: "off",
  policyAlerts: "off",
  lifecycleEmails: false,
  drillDailyCap: DRILL_DAILY_CAP.default,
};

export async function readNotificationPreferences(
  db: DB,
  userId: string,
): Promise<NotificationPreferences> {
  const [row] = await db
    .select({
      drillReminders: memberPreferences.drillReminders,
      policyAlerts: memberPreferences.policyAlerts,
      lifecycleEmails: memberPreferences.lifecycleEmails,
      drillDailyCap: memberPreferences.drillDailyCap,
    })
    .from(memberPreferences)
    .where(eq(memberPreferences.userId, userId))
    .limit(1);
  return row ?? { ...DEFAULT_NOTIFICATION_PREFERENCES };
}

/**
 * Change only the given settings. An opt-in stores when it was given and
 * keeps that time while it stays on; turning it off clears it.
 */
export async function updateNotificationPreferences(
  db: DB,
  userId: string,
  input: {
    drillReminders?: DrillReminderSetting;
    policyAlerts?: PolicyAlertSetting;
    lifecycleEmails?: boolean;
    drillDailyCap?: number;
  },
): Promise<NotificationPreferences> {
  return db.transaction(async (tx) => {
    await tx
      .insert(memberPreferences)
      .values({ userId })
      .onConflictDoNothing({ target: memberPreferences.userId });
    const [before] = await tx
      .select()
      .from(memberPreferences)
      .where(eq(memberPreferences.userId, userId))
      .for("update");
    const now = new Date();
    const consent = (on: boolean, previous: Date | null | undefined) =>
      on ? (previous ?? now) : null;
    const [row] = await tx
      .update(memberPreferences)
      .set({
        ...(input.drillReminders !== undefined
          ? {
              drillReminders: input.drillReminders,
              drillRemindersConsentAt: consent(
                input.drillReminders !== "off",
                before?.drillRemindersConsentAt,
              ),
            }
          : {}),
        ...(input.policyAlerts !== undefined
          ? {
              policyAlerts: input.policyAlerts,
              policyAlertsConsentAt: consent(
                input.policyAlerts !== "off",
                before?.policyAlertsConsentAt,
              ),
            }
          : {}),
        ...(input.lifecycleEmails !== undefined
          ? {
              lifecycleEmails: input.lifecycleEmails,
              lifecycleConsentAt: consent(
                input.lifecycleEmails,
                before?.lifecycleConsentAt,
              ),
            }
          : {}),
        ...(input.drillDailyCap !== undefined
          ? { drillDailyCap: input.drillDailyCap }
          : {}),
        updatedAt: now,
      })
      .where(eq(memberPreferences.userId, userId))
      .returning();
    if (!row) throw new Error("notification_preferences_missing");
    return {
      drillReminders: row.drillReminders,
      policyAlerts: row.policyAlerts,
      lifecycleEmails: row.lifecycleEmails,
      drillDailyCap: row.drillDailyCap,
    };
  });
}

/** Turn one scope off. Idempotent; says nothing about the account. */
export async function unsubscribeNotifications(
  db: DB,
  userId: string,
  scope: UnsubscribeScope,
): Promise<void> {
  await db
    .update(memberPreferences)
    .set({
      ...(scope === "drill_reminders"
        ? { drillReminders: "off" as const, drillRemindersConsentAt: null }
        : scope === "policy_alerts"
          ? { policyAlerts: "off" as const, policyAlertsConsentAt: null }
          : { lifecycleEmails: false, lifecycleConsentAt: null }),
      updatedAt: new Date(),
    })
    .where(eq(memberPreferences.userId, userId));
}

export type UnsubscribeLinks = { page: string; oneClick: string };
export function unsubscribeLinks(
  userId: string,
  category: NotificationCategory,
  locale: Locale,
): UnsubscribeLinks {
  const token = encodeURIComponent(
    signNotificationToken({ s: userId, c: unsubscribeScopeFor(category) }),
  );
  return {
    page: absoluteSiteUrl(
      `/${locale}/notifications/unsubscribe?token=${token}`,
    ),
    oneClick: absoluteSiteUrl(
      `/api/prepkit/notifications/unsubscribe?token=${token}`,
    ),
  };
}

/** The stored language, or English when the member never chose one. */
export function memberLocale(value: string | null | undefined): Locale {
  return value && isLocale(value) ? value : defaultLocale;
}

// ── Delivery job ────────────────────────────────────────────────────────────

export type DueNotification = {
  userId: string;
  email: string;
  locale: Locale;
  category: NotificationCategory;
  /** Names the item, for example `drill:2026-12-13`. Never content. */
  itemKey: string;
  render: (links: UnsubscribeLinks) => RenderedEmail;
};
/**
 * One producer of due items. A source returns only members who opted in;
 * the ledger decides what was already sent.
 */
export type NotificationSource = {
  category: NotificationCategory;
  collect: (
    db: DB,
    opts: { now: Date; limit: number },
  ) => Promise<DueNotification[]>;
};

export const NOTIFICATION_MAX_ATTEMPTS = 3;
export type NotificationRun = {
  dryRun: boolean;
  due: number;
  sent: number;
  failed: number;
  /** Already claimed, sent, or out of attempts. */
  skipped: number;
  byCategory: Partial<Record<NotificationCategory, number>>;
};

/** Claim one item, or a failed one with attempts left. */
async function claim(db: DB, item: DueNotification): Promise<string | null> {
  const [fresh] = await db
    .insert(notificationDeliveries)
    .values({
      userId: item.userId,
      category: item.category,
      itemKey: item.itemKey,
      channel: "email",
      status: "claimed",
    })
    .onConflictDoNothing()
    .returning({ id: notificationDeliveries.id });
  if (fresh) return fresh.id;
  const [retried] = await db
    .update(notificationDeliveries)
    .set({
      status: "claimed",
      attempts: sql`${notificationDeliveries.attempts} + 1`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(notificationDeliveries.userId, item.userId),
        eq(notificationDeliveries.itemKey, item.itemKey),
        eq(notificationDeliveries.channel, "email"),
        eq(notificationDeliveries.status, "failed"),
        lt(notificationDeliveries.attempts, NOTIFICATION_MAX_ATTEMPTS),
      ),
    )
    .returning({ id: notificationDeliveries.id });
  return retried?.id ?? null;
}

async function alreadyHandled(
  db: DB,
  items: DueNotification[],
): Promise<Set<string>> {
  if (!items.length) return new Set();
  const rows = await db
    .select({
      userId: notificationDeliveries.userId,
      itemKey: notificationDeliveries.itemKey,
      status: notificationDeliveries.status,
      attempts: notificationDeliveries.attempts,
    })
    .from(notificationDeliveries)
    .where(
      and(
        eq(notificationDeliveries.channel, "email"),
        inArray(
          notificationDeliveries.userId,
          items.map((item) => item.userId),
        ),
        inArray(
          notificationDeliveries.itemKey,
          items.map((item) => item.itemKey),
        ),
      ),
    );
  return new Set(
    rows
      .filter(
        (row) =>
          row.status !== "failed" || row.attempts >= NOTIFICATION_MAX_ATTEMPTS,
      )
      .map((row) => `${row.userId}:${row.itemKey}`),
  );
}

/**
 * Send, or in a dry run only count, every due item. A crash between claim and
 * send leaves the row claimed and the item unsent: at most once, never twice.
 * The result holds counts only; no address or content is returned or logged.
 */
export async function runNotifications(
  db: DB,
  sources: readonly NotificationSource[],
  opts: { send: boolean; now?: Date; limit?: number },
): Promise<NotificationRun> {
  const now = opts.now ?? new Date();
  const run: NotificationRun = {
    dryRun: !opts.send,
    due: 0,
    sent: 0,
    failed: 0,
    skipped: 0,
    byCategory: {},
  };
  for (const source of sources) {
    const items = await source.collect(db, { now, limit: opts.limit ?? 500 });
    const handled = await alreadyHandled(db, items);
    for (const item of items) {
      if (handled.has(`${item.userId}:${item.itemKey}`)) {
        run.skipped++;
        continue;
      }
      run.due++;
      run.byCategory[item.category] = (run.byCategory[item.category] ?? 0) + 1;
      if (!opts.send) continue;
      const id = await claim(db, item);
      if (!id) {
        run.due--;
        run.skipped++;
        continue;
      }
      const links = unsubscribeLinks(item.userId, item.category, item.locale);
      const result = await sendEmail({
        kind: "notification",
        to: item.email,
        locale: item.locale,
        rendered: item.render(links),
        oneClickUnsubscribeUrl: links.oneClick,
      });
      await db
        .update(notificationDeliveries)
        .set({
          status: result.ok ? "sent" : "failed",
          updatedAt: new Date(),
        })
        .where(eq(notificationDeliveries.id, id));
      if (result.ok) run.sent++;
      else run.failed++;
    }
  }
  return run;
}
