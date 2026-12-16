import "server-only";

import { createHash } from "node:crypto";
import { featureFlags } from "@/lib/prepkit/features";
import { absoluteSiteUrl } from "@/lib/seo/site";
import type { DB } from "@/server/db/client";
import {
  companies,
  companyChanges,
  editorialAuditEvents,
  favorites,
  memberPreferences,
  memberRoles,
  notificationDeliveries,
  users,
} from "@/server/db/schema";
import {
  type PolicyChangeEmailItem,
  renderPolicyChangeEmail,
} from "@/server/email/templates/policy-change";
import { and, asc, desc, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";

import {
  type DueNotification,
  type NotificationSource,
  memberLocale,
} from "./notifications";

/**
 * Company AI-policy change entries (prompt 67, Phase 4): the publish action, the public history, the member notice and the alert
 * sources. Detection itself lives in
 * `scripts/prepkit-company-policy-changes.mjs`, shared with the seed.
 */
export type CompanyChangeRow = typeof companyChanges.$inferSelect;

export class CompanyChangeError extends Error {
  constructor(
    readonly code: "BAD_REQUEST" | "NOT_FOUND" | "CONFLICT" | "FORBIDDEN",
  ) {
    super(code);
    this.name = "CompanyChangeError";
  }
}

/** A public change: what a history row, the feed and an email show. */
export type PublicCompanyChange = {
  id: string;
  companySlug: string;
  companyName: string;
  field: CompanyChangeRow["field"];
  oldValue: string | null;
  newValue: string | null;
  sourceUrl: string | null;
  sourceDate: string | null;
  recordedAt: string;
  publishedAt: string;
  note: string | null;
  noteLocale: string;
  minor: boolean;
};

const publicColumns = {
  id: companyChanges.id,
  companyId: companyChanges.companyId,
  companySlug: companies.slug,
  companyName: companies.name,
  field: companyChanges.field,
  oldValue: companyChanges.oldValue,
  newValue: companyChanges.newValue,
  sourceUrl: companyChanges.sourceUrl,
  sourceDate: companyChanges.sourceDate,
  recordedAt: companyChanges.recordedAt,
  publishedAt: companyChanges.publishedAt,
  note: companyChanges.note,
  noteLocale: companyChanges.noteLocale,
  minor: companyChanges.minor,
};
type PublicRow = {
  id: string;
  companyId: string;
  companySlug: string;
  companyName: string;
  field: CompanyChangeRow["field"];
  oldValue: string | null;
  newValue: string | null;
  sourceUrl: string | null;
  sourceDate: string | null;
  recordedAt: Date;
  publishedAt: Date | null;
  note: string | null;
  noteLocale: string;
  minor: boolean;
};
const toPublic = (row: PublicRow): PublicCompanyChange => ({
  id: row.id,
  companySlug: row.companySlug,
  companyName: row.companyName,
  field: row.field,
  oldValue: row.oldValue,
  newValue: row.newValue,
  sourceUrl: row.sourceUrl,
  sourceDate: row.sourceDate,
  recordedAt: row.recordedAt.toISOString(),
  publishedAt: (row.publishedAt ?? row.recordedAt).toISOString(),
  note: row.note,
  noteLocale: row.noteLocale,
  minor: row.minor,
});
const published = and(
  eq(companyChanges.status, "published"),
  eq(companies.status, "approved"),
);

// ── Public reads (C.5) ─────────────────────────────────────────────────────

/** Published history per company id, newest first. */
export async function companyChangeHistory(
  db: DB,
  companyIds?: readonly string[],
): Promise<Map<string, PublicCompanyChange[]>> {
  if (companyIds && companyIds.length === 0) return new Map();
  const rows = await db
    .select(publicColumns)
    .from(companyChanges)
    .innerJoin(companies, eq(companies.id, companyChanges.companyId))
    .where(
      and(
        published,
        companyIds
          ? inArray(companyChanges.companyId, [...companyIds])
          : undefined,
      ),
    )
    .orderBy(desc(companyChanges.publishedAt), asc(companyChanges.field));
  const out = new Map<string, PublicCompanyChange[]>();
  for (const row of rows)
    out.set(row.companyId, [...(out.get(row.companyId) ?? []), toPublic(row)]);
  return out;
}

/** The site-wide recent changes, newest first. */
export async function recentCompanyChanges(
  db: DB,
  limit = 100,
): Promise<PublicCompanyChange[]> {
  const rows = await db
    .select(publicColumns)
    .from(companyChanges)
    .innerJoin(companies, eq(companies.id, companyChanges.companyId))
    .where(published)
    .orderBy(desc(companyChanges.publishedAt), asc(companyChanges.field))
    .limit(Math.min(Math.max(limit, 1), 500));
  return rows.map(toPublic);
}

// ── Publish (C.4) ───────────────────────────────────────────────────────────

export const changePublishInput = z
  .object({
    changeIds: z.array(z.string().uuid()).min(1).max(20),
    note: z.string().trim().min(1).max(600),
    noteLocale: z.enum(["en", "es", "fr", "de", "ar", "ru", "zh", "ja"]),
    minor: z.boolean(),
    idempotencyKey: z.string().uuid(),
  })
  .strict();
export type ChangePublishInput = z.infer<typeof changePublishInput>;

/**
 * Publish draft entries of one company with a human-written note. Admin
 * only, audited, idempotent on the request key: a retry with the same input
 * returns the stored result. Publishing sends nothing itself: the
 * notification job picks up non-minor entries.
 */
export async function publishChanges(
  db: DB,
  actorId: string,
  raw: ChangePublishInput,
  now = new Date(),
) {
  const input = changePublishInput.parse(raw);
  const key = createHash("sha256")
    .update(`company-change:${input.idempotencyKey}`)
    .digest("hex");
  const requestHash = createHash("sha256")
    .update(
      JSON.stringify({ ...input, changeIds: [...input.changeIds].sort() }),
    )
    .digest("hex");
  return db.transaction(async (tx) => {
    const [actor] = await tx
      .select({ role: memberRoles.role })
      .from(memberRoles)
      .where(eq(memberRoles.userId, actorId))
      .for("share");
    if (actor?.role !== "admin") throw new CompanyChangeError("FORBIDDEN");
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`company-change:${key}`}))`,
    );
    const [prior] = await tx
      .select()
      .from(editorialAuditEvents)
      .where(
        and(
          eq(editorialAuditEvents.actorUserId, actorId),
          eq(editorialAuditEvents.idempotencyKey, key),
        ),
      );
    if (prior) {
      if (prior.requestHash !== requestHash)
        throw new CompanyChangeError("CONFLICT");
      return { published: input.changeIds.length, replayed: true };
    }
    const rows = await tx
      .select()
      .from(companyChanges)
      .where(inArray(companyChanges.id, input.changeIds))
      .for("update");
    if (rows.length !== input.changeIds.length)
      throw new CompanyChangeError("NOT_FOUND");
    if (rows.some((row) => row.status !== "draft"))
      throw new CompanyChangeError("CONFLICT");
    const companyIds = new Set(rows.map((row) => row.companyId));
    if (companyIds.size !== 1) throw new CompanyChangeError("BAD_REQUEST");
    await tx
      .update(companyChanges)
      .set({
        status: "published",
        note: input.note,
        noteLocale: input.noteLocale,
        minor: input.minor,
        publishedBy: actorId,
        publishedAt: now,
      })
      .where(inArray(companyChanges.id, input.changeIds));
    await tx.insert(editorialAuditEvents).values({
      actorUserId: actorId,
      aggregate: "company_change",
      entityId: [...companyIds][0] as string,
      action: input.minor ? "publish_minor" : "publish",
      reason: `Published ${rows.length} AI-policy change(s): ${rows.map((row) => row.field).join(", ")}`,
      idempotencyKey: key,
      requestHash,
      verifiedAt: null,
    });
    return { published: rows.length, replayed: false };
  });
}

// ── Member notice (C.7, Free) ──────────────────────────────────────────────

/** Published changes to the member's saved companies they have not seen. */
export async function unseenChanges(db: DB, userId: string, now = new Date()) {
  const [prefs] = await db
    .select({ seenAt: memberPreferences.policyChangesSeenAt })
    .from(memberPreferences)
    .where(eq(memberPreferences.userId, userId))
    .limit(1);
  // Never seen: the last 30 days, so a first visit is not a wall of history.
  const since = prefs?.seenAt ?? new Date(now.getTime() - 30 * 86_400_000);
  const saved = db
    .select({ id: favorites.targetId })
    .from(favorites)
    .where(
      and(eq(favorites.userId, userId), eq(favorites.targetType, "company")),
    );
  const rows = await db
    .select(publicColumns)
    .from(companyChanges)
    .innerJoin(companies, eq(companies.id, companyChanges.companyId))
    .where(
      and(
        published,
        ne(companyChanges.origin, "backfill"),
        inArray(companyChanges.companyId, saved),
        gt(companyChanges.publishedAt, since),
      ),
    )
    .orderBy(desc(companyChanges.publishedAt))
    .limit(20);
  return rows.map(toPublic);
}

export async function markChangesSeen(
  db: DB,
  userId: string,
  now = new Date(),
) {
  await db
    .insert(memberPreferences)
    .values({ userId, policyChangesSeenAt: now })
    .onConflictDoUpdate({
      target: memberPreferences.userId,
      set: { policyChangesSeenAt: now, updatedAt: now },
    });
  return { seen: true as const };
}

// ── Alerts (C.7) ───────────────────────────────────────────────────────────

/** A change waits this long after publishing so close publishes batch. */
export const ALERT_SETTLE_MS = 15 * 60_000;

function emailItem(change: PublicCompanyChange): PolicyChangeEmailItem {
  return {
    company: change.companyName,
    field: change.field,
    oldValue: change.oldValue,
    newValue: change.newValue,
    sourceUrl: change.sourceUrl,
    sourceDate: change.sourceDate,
    publishedAt: change.publishedAt,
    note: change.note,
    noteLocale: change.noteLocale,
    companyUrlPath: `/companies/ai-policies#company-${change.companySlug}`,
  };
}

type Watcher = {
  userId: string;
  email: string;
  locale: string | null;
  setting: "off" | "each" | "weekly";
};

async function alertWatchers(
  db: DB,
  setting: "each" | "weekly",
  limit: number,
): Promise<Watcher[]> {
  return db
    .selectDistinct({
      userId: users.id,
      email: users.email,
      locale: memberPreferences.locale,
      setting: memberPreferences.policyAlerts,
    })
    .from(memberPreferences)
    .innerJoin(users, eq(users.id, memberPreferences.userId))
    .innerJoin(
      favorites,
      and(eq(favorites.userId, users.id), eq(favorites.targetType, "company")),
    )
    .where(
      and(
        eq(memberPreferences.policyAlerts, setting),
        eq(users.emailVerified, true),
      ),
    )
    .limit(limit) as Promise<Watcher[]>;
}

/** Changes to a member's saved companies published in a window. */
async function memberChanges(
  db: DB,
  userId: string,
  after: Date,
  until: Date,
): Promise<PublicCompanyChange[]> {
  const saved = db
    .select({ id: favorites.targetId })
    .from(favorites)
    .where(
      and(eq(favorites.userId, userId), eq(favorites.targetType, "company")),
    );
  const rows = await db
    .select(publicColumns)
    .from(companyChanges)
    .innerJoin(companies, eq(companies.id, companyChanges.companyId))
    .where(
      and(
        published,
        eq(companyChanges.minor, false),
        ne(companyChanges.origin, "backfill"),
        inArray(companyChanges.companyId, saved),
        gt(companyChanges.publishedAt, after),
        sql`${companyChanges.publishedAt} <= ${until.toISOString()}::timestamptz`,
      ),
    )
    .orderBy(asc(companyChanges.publishedAt), asc(companyChanges.field));
  return rows.map(toPublic);
}

/**
 * The newest change instant already sent to this member, read from the
 * ledger item keys (`changes:<epoch ms>`): each change goes out once.
 */
async function lastSentWatermark(db: DB, userId: string, since: Date) {
  const rows = await db
    .select({ itemKey: notificationDeliveries.itemKey })
    .from(notificationDeliveries)
    .where(
      and(
        eq(notificationDeliveries.userId, userId),
        eq(notificationDeliveries.category, "policy_alert"),
      ),
    );
  const instants = rows
    .map((row) => Number(row.itemKey.replace(/^changes:/, "")))
    .filter((value) => Number.isFinite(value) && value > 0);
  return instants.length ? new Date(Math.max(...instants)) : since;
}

/**
 * "Each change" alerts: members who saved the company and chose email.
 * Changes published close together (within the settle window, or since
 * the last run) go in one message; the item key is the newest change's
 * instant, so a change is never sent twice.
 */
export const policyAlertSource: NotificationSource = {
  category: "policy_alert",
  async collect(db, { now, limit }) {
    if (!featureFlags().changeAlerts) return [];
    const until = new Date(now.getTime() - ALERT_SETTLE_MS);
    const out: DueNotification[] = [];
    for (const watcher of await alertWatchers(db, "each", limit)) {
      // Only changes published after the member chose alerts' first run.
      const after = await lastSentWatermark(
        db,
        watcher.userId,
        new Date(now.getTime() - 7 * 86_400_000),
      );
      const changes = await memberChanges(db, watcher.userId, after, until);
      if (!changes.length) continue;
      const newest = changes.at(-1)?.publishedAt as string;
      // Ledger keys are lowercase: the instant as epoch milliseconds.
      out.push(
        alertItem(watcher, "each", changes, `changes:${Date.parse(newest)}`),
      );
    }
    return out;
  },
};

/** ISO week label (`2026-W50`) of a UTC instant. */
export function isoWeek(date: Date): string {
  const d = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const dayNumber = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNumber);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(
    ((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7,
  );
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/**
 * The weekly digest, a separate choice: on Mondays (UTC), every change of
 * the past seven days to the member's saved companies, one message a week.
 */
export const policyDigestSource: NotificationSource = {
  category: "policy_digest",
  async collect(db, { now, limit }) {
    if (!featureFlags().changeAlerts || now.getUTCDay() !== 1) return [];
    const out: DueNotification[] = [];
    const after = new Date(now.getTime() - 7 * 86_400_000);
    for (const watcher of await alertWatchers(db, "weekly", limit)) {
      const changes = await memberChanges(db, watcher.userId, after, now);
      if (!changes.length) continue;
      out.push(
        alertItem(
          watcher,
          "weekly",
          changes,
          `digest:${isoWeek(now).toLowerCase()}`,
        ),
      );
    }
    return out;
  },
};

function alertItem(
  watcher: Watcher,
  kind: "each" | "weekly",
  changes: PublicCompanyChange[],
  itemKey: string,
): DueNotification {
  const locale = memberLocale(watcher.locale);
  return {
    userId: watcher.userId,
    email: watcher.email,
    locale,
    category: kind === "each" ? "policy_alert" : "policy_digest",
    itemKey,
    render: (links) =>
      renderPolicyChangeEmail({
        locale,
        kind,
        items: changes.map(emailItem),
        changesUrl: absoluteSiteUrl(`/${locale}/companies/ai-policies/changes`),
        settingsUrl: absoluteSiteUrl(`/${locale}/member/settings`),
        unsubscribeUrl: links.page,
      }),
  };
}

/**
 * Company AI policies due for review: unverified, unknown, or past their own
 * review window. The scheduled notification job reports the count.
 */
export async function policiesDueForReview(
  db: DB,
  now: Date = new Date(),
): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(companies)
    .where(
      sql`(${companies.verificationStatus} = 'unverified' or ${companies.allowsAI} = 'unknown' or ${now.toISOString()}::timestamptz >= ${companies.verifiedAt} + ${companies.policyStaleDays} * interval '1 day')`,
    );
  return Number(row?.n ?? 0);
}
