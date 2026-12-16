import "server-only";

import { and, count, desc, eq, inArray, sql } from "drizzle-orm";

import type { Locale } from "@/lib/i18n/config";
import {
  INTERVIEW_TREND_REPORT_LIMIT,
  type TrendGroup,
  groupInterviewTrends,
} from "@/lib/prepkit/interview-history";
import {
  ACCOUNT_EXPORT_FORMAT,
  ACCOUNT_EXPORT_VERSION,
  type AccountPreferences,
  DEFAULT_ACCOUNT_PREFERENCES,
  matchesAccountEmail,
} from "@/lib/prepkit/member-area";
import {
  FAVORITE_TARGET_TYPES,
  type FavoriteTargetType,
} from "@/lib/prepkit/roadmaps";
import type { DB } from "@/server/db/client";
import {
  accountAuditEvents,
  companies,
  favorites,
  flashcardProgress,
  interviewReports,
  interviewSessions,
  interviewTurns,
  itemReports,
  listingUpvotes,
  listings,
  memberPreferences,
  memberRoadmapListings,
  notificationDeliveries,
  originalQuestions,
  questions,
  roadmapProgress,
  roadmaps,
  rubricScores,
  submissions,
  supportMessages,
  supportTickets,
  users,
} from "@/server/db/schema";

import {
  type SkillProfile,
  buildSkillProfile,
} from "@/lib/prepkit/skill-profile";

import { exportDrills } from "./drills";
import { exportJobs } from "./jobs";
import { readNotificationPreferences } from "./notifications";
import { stepNodeSql } from "./roadmaps";
import { exportRounds } from "./scenarios";

/**
 * Member account reads and writes (prompt 37): dashboard read models,
 * profile and preference changes, data export, and account deletion. Every
 * function takes the member id from the verified session (the router), never
 * from input. Writes append a `prepkit_account_audit_events` row holding
 * field names and counts only.
 */

export type AccountErrorKey =
  | "accountValidation"
  | "accountDeleteConfirmMismatch"
  | "accountDeleteBlocked"
  | "notFound";

export class AccountError extends Error {
  constructor(
    readonly code:
      | "BAD_REQUEST"
      | "CONFLICT"
      | "NOT_FOUND"
      | "SERVICE_UNAVAILABLE",
    readonly key: AccountErrorKey,
  ) {
    super(key);
    this.name = "AccountError";
  }
}

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

async function audit(
  tx: Tx | DB,
  userId: string,
  eventType:
    | "profile_updated"
    | "preferences_updated"
    | "data_exported"
    | "account_deleted",
  requestId: string,
  payload: Record<string, unknown>,
) {
  await tx
    .insert(accountAuditEvents)
    .values({ userId, eventType, requestId, payload })
    .onConflictDoNothing();
}

// ── Profile and preferences ─────────────────────────────────────────────────

export async function readAccountPreferences(
  db: DB | Tx,
  userId: string,
): Promise<AccountPreferences> {
  const [row] = await db
    .select()
    .from(memberPreferences)
    .where(eq(memberPreferences.userId, userId))
    .limit(1);
  if (!row) return { ...DEFAULT_ACCOUNT_PREFERENCES };
  return {
    locale: (row.locale as Locale | null) ?? null,
    newsletterOptIn: row.newsletterOptIn,
    newsletterConsentAt: iso(row.newsletterConsentAt),
    submissionEmails: row.submissionEmails,
  };
}

export async function readAccountProfile(db: DB, userId: string) {
  const [user] = await db
    .select({
      name: users.name,
      email: users.email,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) throw new AccountError("NOT_FOUND", "notFound");
  return {
    name: user.name ?? "",
    email: user.email,
    createdAt: user.createdAt.toISOString(),
    preferences: await readAccountPreferences(db, userId),
  };
}

export async function updateAccountProfile(
  db: DB,
  userId: string,
  input: { name: string; requestId: string },
) {
  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(users)
      .set({ name: input.name.trim() || null, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning({ name: users.name });
    if (!updated) throw new AccountError("NOT_FOUND", "notFound");
    await audit(tx, userId, "profile_updated", input.requestId, {
      fields: ["name"],
    });
    return { name: updated.name ?? "" };
  });
}

export async function updateAccountPreferences(
  db: DB,
  userId: string,
  input: {
    locale: Locale | null;
    newsletterOptIn: boolean;
    submissionEmails: boolean;
    requestId: string;
  },
): Promise<AccountPreferences> {
  return db.transaction(async (tx) => {
    const before = await readAccountPreferences(tx, userId);
    // Consent keeps its original time while it stays given; withdrawing it
    // clears the time so a later opt-in records a fresh consent.
    const consentAt = input.newsletterOptIn
      ? before.newsletterOptIn && before.newsletterConsentAt
        ? new Date(before.newsletterConsentAt)
        : new Date()
      : null;
    const values = {
      locale: input.locale,
      newsletterOptIn: input.newsletterOptIn,
      newsletterConsentAt: consentAt,
      submissionEmails: input.submissionEmails,
      updatedAt: new Date(),
    };
    await tx
      .insert(memberPreferences)
      .values({ userId, ...values })
      .onConflictDoUpdate({ target: memberPreferences.userId, set: values });
    const changed = (
      ["locale", "newsletterOptIn", "submissionEmails"] as const
    ).filter((key) => before[key] !== input[key]);
    await audit(tx, userId, "preferences_updated", input.requestId, {
      fields: changed,
    });
    return {
      locale: input.locale,
      newsletterOptIn: input.newsletterOptIn,
      newsletterConsentAt: iso(consentAt),
      submissionEmails: input.submissionEmails,
    };
  });
}

/**
 * Prompt 62 P1-1: set only the preferred locale, keeping the newsletter and
 * submission-email choices. Idempotent: the same value writes the same row,
 * and the audit event is keyed by the request id.
 */
export async function updateAccountLocale(
  db: DB,
  userId: string,
  input: { locale: Locale | null; requestId: string },
): Promise<AccountPreferences> {
  return db.transaction(async (tx) => {
    const before = await readAccountPreferences(tx, userId);
    const updatedAt = new Date();
    await tx
      .insert(memberPreferences)
      .values({
        userId,
        locale: input.locale,
        newsletterOptIn: before.newsletterOptIn,
        newsletterConsentAt: before.newsletterConsentAt
          ? new Date(before.newsletterConsentAt)
          : null,
        submissionEmails: before.submissionEmails,
        updatedAt,
      })
      .onConflictDoUpdate({
        target: memberPreferences.userId,
        set: { locale: input.locale, updatedAt },
      });
    await audit(tx, userId, "preferences_updated", input.requestId, {
      fields: before.locale === input.locale ? [] : ["locale"],
    });
    return { ...before, locale: input.locale };
  });
}

// ── Dashboard read models ───────────────────────────────────────────────────

export type SavedItem = {
  targetType: FavoriteTargetType;
  targetId: string;
  title: string | null;
  slug: string | null;
  /** False when the item was unpublished after it was saved. */
  available: boolean;
  savedAt: string;
};

type TargetInfo = { title: string; slug: string; approved: boolean };

async function targetInfo(
  db: DB | Tx,
  targetType: FavoriteTargetType,
  ids: string[],
): Promise<Map<string, TargetInfo>> {
  const out = new Map<string, TargetInfo>();
  if (ids.length === 0) return out;
  const rows =
    targetType === "listing"
      ? await db
          .select({
            id: listings.id,
            title: listings.title,
            slug: listings.slug,
            status: listings.status,
          })
          .from(listings)
          .where(inArray(listings.id, ids))
      : targetType === "company"
        ? await db
            .select({
              id: companies.id,
              title: companies.name,
              slug: companies.slug,
              status: companies.status,
            })
            .from(companies)
            .where(inArray(companies.id, ids))
        : targetType === "question"
          ? await db
              .select({
                id: questions.id,
                title: questions.title,
                slug: questions.slug,
                status: questions.status,
              })
              .from(questions)
              .where(inArray(questions.id, ids))
          : await db
              .select({
                id: roadmaps.id,
                title: roadmaps.title,
                slug: roadmaps.slug,
                status: roadmaps.status,
              })
              .from(roadmaps)
              .where(inArray(roadmaps.id, ids));
  for (const row of rows) {
    out.set(row.id, {
      title: row.title,
      slug: row.slug,
      approved: row.status === "approved",
    });
  }
  return out;
}

async function describeFavorites(
  db: DB | Tx,
  rows: { targetType: string; targetId: string; createdAt: Date }[],
): Promise<SavedItem[]> {
  const byType = new Map<FavoriteTargetType, Map<string, TargetInfo>>();
  for (const type of FAVORITE_TARGET_TYPES) {
    const ids = rows
      .filter((row) => row.targetType === type)
      .map((row) => row.targetId);
    byType.set(type, await targetInfo(db, type, ids));
  }
  return rows.map((row) => {
    const type = row.targetType as FavoriteTargetType;
    const info = byType.get(type)?.get(row.targetId);
    return {
      targetType: type,
      targetId: row.targetId,
      title: info?.approved ? info.title : null,
      slug: info?.approved ? info.slug : null,
      available: Boolean(info?.approved),
      savedAt: row.createdAt.toISOString(),
    };
  });
}

export async function savedTotals(
  db: DB,
  userId: string,
): Promise<Record<FavoriteTargetType, number>> {
  const rows = await db
    .select({ targetType: favorites.targetType, total: count() })
    .from(favorites)
    .where(eq(favorites.userId, userId))
    .groupBy(favorites.targetType);
  const totals = Object.fromEntries(
    FAVORITE_TARGET_TYPES.map((type) => [type, 0]),
  ) as Record<FavoriteTargetType, number>;
  for (const row of rows) {
    if ((FAVORITE_TARGET_TYPES as readonly string[]).includes(row.targetType)) {
      totals[row.targetType as FavoriteTargetType] = Number(row.total);
    }
  }
  return totals;
}

/** Newest saved items, optionally of one type, with offset paging. */
export async function listSavedItems(
  db: DB,
  userId: string,
  input: { targetType?: FavoriteTargetType; limit: number; offset: number },
): Promise<{ items: SavedItem[]; hasMore: boolean }> {
  const rows = await db
    .select({
      targetType: favorites.targetType,
      targetId: favorites.targetId,
      createdAt: favorites.createdAt,
    })
    .from(favorites)
    .where(
      and(
        eq(favorites.userId, userId),
        input.targetType
          ? eq(favorites.targetType, input.targetType)
          : undefined,
      ),
    )
    .orderBy(desc(favorites.createdAt), desc(favorites.targetId))
    .limit(input.limit + 1)
    .offset(input.offset);
  return {
    items: await describeFavorites(db, rows.slice(0, input.limit)),
    hasMore: rows.length > input.limit,
  };
}

export type ProgressSummary = {
  roadmapId: string;
  title: string | null;
  slug: string | null;
  available: boolean;
  completed: number;
  total: number;
  updatedAt: string;
};

export async function progressSummaries(
  db: DB,
  userId: string,
): Promise<ProgressSummary[]> {
  const rows = await db
    .select({
      roadmapId: roadmapProgress.roadmapId,
      updatedAt: roadmapProgress.updatedAt,
      title: roadmaps.title,
      slug: roadmaps.slug,
      status: roadmaps.status,
      // Prompt 64 P0-3: trackable steps only (not the introduction or a
      // section heading), the same list the roadmap page renders.
      total: sql<number>`(select count(*)::int from prepkit_roadmap_nodes n where n.roadmap_id = "prepkit_roadmap_progress"."roadmap_id" and ${stepNodeSql("n")})`,
      // Completed steps whose node still exists in this roadmap's tree, the
      // same rule the free-limit count uses (owner decision D3).
      completed: sql<number>`(select count(*)::int from unnest("prepkit_roadmap_progress"."completed_node_ids") as c(node_id) join prepkit_roadmap_nodes n on n.id = c.node_id and n.roadmap_id = "prepkit_roadmap_progress"."roadmap_id" where ${stepNodeSql("n")})`,
    })
    .from(roadmapProgress)
    .innerJoin(roadmaps, eq(roadmaps.id, roadmapProgress.roadmapId))
    .where(eq(roadmapProgress.userId, userId))
    .orderBy(desc(roadmapProgress.updatedAt), roadmapProgress.roadmapId);
  return rows
    .filter((row) => Number(row.completed) > 0)
    .map((row) => {
      const approved = row.status === "approved";
      return {
        roadmapId: row.roadmapId,
        title: approved ? row.title : null,
        slug: approved ? row.slug : null,
        available: approved,
        completed: Number(row.completed),
        total: Number(row.total),
        updatedAt: row.updatedAt.toISOString(),
      };
    });
}

export type InterviewSummary = {
  id: string;
  mode: string;
  status: "active" | "completed" | "abandoned";
  startedAt: string;
  endedAt: string | null;
  /** Prompt 61: the approved catalog question practised, if any. */
  question: { slug: string; title: string } | null;
  report: {
    criteria: {
      key: string;
      assessed: boolean;
      score: number | null;
    }[];
  } | null;
};

const REPORT_CRITERIA = [
  "correctness",
  "communication",
  "tradeoffs",
  "ai_fluency",
] as const;

/** Owned sessions, newest first, with their accepted report and question. */
async function interviewSummaries(
  db: DB,
  userId: string,
  limit: number,
  after?: { startedAt: string; id: string },
): Promise<Array<InterviewSummary & { cursorAt: string }>> {
  const rows = await db
    .select({
      id: interviewSessions.id,
      mode: interviewSessions.mode,
      status: interviewSessions.status,
      startedAt: interviewSessions.startedAt,
      // Full microsecond precision, so equal-millisecond rows page exactly.
      cursorAt: sql<string>`to_char(${interviewSessions.startedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      endedAt: interviewSessions.endedAt,
      report: interviewReports.report,
      questionSlug: questions.slug,
      questionTitle: questions.title,
    })
    .from(interviewSessions)
    .leftJoin(
      interviewReports,
      eq(interviewReports.sessionId, interviewSessions.id),
    )
    .leftJoin(
      questions,
      and(
        eq(questions.id, interviewSessions.questionId),
        eq(questions.status, "approved"),
      ),
    )
    .where(
      and(
        eq(interviewSessions.userId, userId),
        // Prompt 67: drills and AI-allowed rounds have their own lists.
        inArray(interviewSessions.kind, ["mock", "job"]),
        after
          ? sql`(${interviewSessions.startedAt}, ${interviewSessions.id}) < (${after.startedAt}::timestamptz, ${after.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(desc(interviewSessions.startedAt), desc(interviewSessions.id))
    .limit(limit);
  return rows.map((row) => ({
    id: row.id,
    mode: row.mode,
    status: row.status,
    startedAt: row.startedAt.toISOString(),
    endedAt: iso(row.endedAt),
    cursorAt: row.cursorAt,
    question:
      row.questionSlug && row.questionTitle
        ? { slug: row.questionSlug, title: row.questionTitle }
        : null,
    report: row.report
      ? {
          criteria: REPORT_CRITERIA.map((key) => {
            const item = row.report?.[key];
            const assessed = item?.status === "assessed";
            return {
              key,
              assessed,
              score:
                assessed && typeof item?.score === "number" ? item.score : null,
            };
          }),
        }
      : null,
  }));
}

export async function recentInterviews(
  db: DB,
  userId: string,
  limit: number,
): Promise<InterviewSummary[]> {
  return (await interviewSummaries(db, userId, limit)).map(
    ({ cursorAt: _cursorAt, ...summary }) => summary,
  );
}

const HISTORY_CURSOR_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function encodeHistoryCursor(startedAt: string, id: string): string {
  return Buffer.from(JSON.stringify([startedAt, id])).toString("base64url");
}

/** An opaque `(startedAt, id)` position. Anything else is rejected. */
function decodeHistoryCursor(
  value: string,
): { startedAt: string; id: string } | null {
  if (value.length > 200 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(value, "base64url").toString("utf8"),
    );
    if (
      !Array.isArray(parsed) ||
      parsed.length !== 2 ||
      typeof parsed[0] !== "string" ||
      typeof parsed[1] !== "string" ||
      !HISTORY_CURSOR_AT.test(parsed[0]) ||
      Number.isNaN(Date.parse(parsed[0])) ||
      !UUID.test(parsed[1])
    )
      return null;
    return { startedAt: parsed[0], id: parsed[1] };
  } catch {
    return null;
  }
}

/**
 * Prompt 61 P2.11: one keyset page of the member's practice sessions,
 * newest first. The cursor only positions the page; every row is filtered
 * by the session member, so a cursor built from another member's session
 * reveals nothing.
 */
export async function interviewHistory(
  db: DB,
  userId: string,
  input: { cursor?: string; limit: number },
): Promise<{ items: InterviewSummary[]; nextCursor: string | null }> {
  const after = input.cursor ? decodeHistoryCursor(input.cursor) : undefined;
  if (after === null)
    throw new AccountError("BAD_REQUEST", "accountValidation");
  const limit = Math.min(Math.max(input.limit, 1), 50);
  const rows = await interviewSummaries(db, userId, limit + 1, after);
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(({ cursorAt: _cursorAt, ...summary }) => summary),
    nextCursor:
      rows.length > limit && last
        ? encodeHistoryCursor(last.cursorAt, last.id)
        : null,
  };
}

/**
 * Prompt 61 P2.11: rubric trends from the member's accepted reports (a
 * report row exists only after server evidence validation), oldest first,
 * grouped by mode and rubric version.
 */
export async function interviewTrends(
  db: DB,
  userId: string,
): Promise<TrendGroup[]> {
  const rows = await db
    .select({
      sessionId: interviewSessions.id,
      mode: interviewSessions.mode,
      startedAt: interviewSessions.startedAt,
      endedAt: interviewSessions.endedAt,
      report: interviewReports.report,
    })
    .from(interviewReports)
    .innerJoin(
      interviewSessions,
      eq(interviewSessions.id, interviewReports.sessionId),
    )
    .where(
      and(
        eq(interviewSessions.userId, userId),
        eq(interviewSessions.status, "completed"),
      ),
    )
    .orderBy(desc(interviewSessions.startedAt), desc(interviewSessions.id))
    .limit(INTERVIEW_TREND_REPORT_LIMIT);
  return groupInterviewTrends(
    rows.reverse().map((row) => ({
      sessionId: row.sessionId,
      mode: row.mode,
      date: (row.endedAt ?? row.startedAt).toISOString(),
      report: row.report,
    })),
  );
}

/** Rubric history rows the profile reads, newest first. */
export const SKILL_PROFILE_ROW_LIMIT = 1000;

/**
 * Prompt 67 W.1: the skill profile from rubric history, part of the trends
 * surface.
 */
export async function skillProfile(
  db: DB,
  userId: string,
): Promise<SkillProfile> {
  const rows = await db
    .select({
      sessionId: rubricScores.sessionId,
      kind: rubricScores.kind,
      dimension: rubricScores.dimension,
      scope: rubricScores.scope,
      status: rubricScores.status,
      score: rubricScores.score,
      evidence: rubricScores.evidence,
      topicId: rubricScores.topicId,
      gradedAt: rubricScores.gradedAt,
    })
    .from(rubricScores)
    .where(eq(rubricScores.userId, userId))
    .orderBy(desc(rubricScores.gradedAt))
    .limit(SKILL_PROFILE_ROW_LIMIT);
  return buildSkillProfile(
    rows.map((row) => ({ ...row, gradedAt: row.gradedAt.toISOString() })),
  );
}

// ── Export ──────────────────────────────────────────────────────────────────

/**
 * Everything PrepKit stores about the member, as JSON. It never contains a
 * provider key: none is stored.
 */
async function exportSupport(db: DB, userId: string) {
  const tickets = await db
    .select({
      id: supportTickets.id,
      publicId: supportTickets.publicId,
      subject: supportTickets.subject,
      category: supportTickets.category,
      status: supportTickets.status,
      locale: supportTickets.locale,
      createdAt: supportTickets.createdAt,
      updatedAt: supportTickets.updatedAt,
    })
    .from(supportTickets)
    .where(eq(supportTickets.userId, userId))
    .orderBy(supportTickets.createdAt);
  const messages = tickets.length
    ? await db
        .select({
          ticketId: supportMessages.ticketId,
          authorType: supportMessages.authorType,
          body: supportMessages.body,
          source: supportMessages.source,
          createdAt: supportMessages.createdAt,
        })
        .from(supportMessages)
        .where(
          inArray(
            supportMessages.ticketId,
            tickets.map((ticket) => ticket.id),
          ),
        )
        .orderBy(supportMessages.createdAt)
    : [];
  return tickets.map(({ id, createdAt, updatedAt, ...ticket }) => ({
    ...ticket,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    messages: messages
      .filter((message) => message.ticketId === id)
      .map(({ ticketId: _ticket, createdAt: at, ...message }) => ({
        ...message,
        createdAt: at.toISOString(),
      })),
  }));
}

export async function exportAccountData(
  db: DB,
  userId: string,
  requestId: string,
) {
  const profile = await readAccountProfile(db, userId);
  const [
    favoriteRows,
    progressRows,
    sessionRows,
    upvoteRows,
    reportRows,
    submissionRows,
    additionRows,
  ] = await Promise.all([
    db
      .select({
        targetType: favorites.targetType,
        targetId: favorites.targetId,
        createdAt: favorites.createdAt,
      })
      .from(favorites)
      .where(eq(favorites.userId, userId))
      .orderBy(desc(favorites.createdAt)),
    db
      .select({
        roadmapId: roadmapProgress.roadmapId,
        completedNodeIds: roadmapProgress.completedNodeIds,
        updatedAt: roadmapProgress.updatedAt,
        title: roadmaps.title,
        slug: roadmaps.slug,
      })
      .from(roadmapProgress)
      .innerJoin(roadmaps, eq(roadmaps.id, roadmapProgress.roadmapId))
      .where(eq(roadmapProgress.userId, userId)),
    db
      .select()
      .from(interviewSessions)
      .where(eq(interviewSessions.userId, userId))
      .orderBy(desc(interviewSessions.startedAt)),
    db
      .select({
        listingId: listingUpvotes.listingId,
        createdAt: listingUpvotes.createdAt,
      })
      .from(listingUpvotes)
      .where(eq(listingUpvotes.userId, userId)),
    db
      .select({
        targetType: itemReports.targetType,
        targetId: itemReports.targetId,
        reason: itemReports.reason,
        details: itemReports.details,
        status: itemReports.status,
        createdAt: itemReports.createdAt,
      })
      .from(itemReports)
      .where(eq(itemReports.userId, userId)),
    db
      .select({
        id: submissions.id,
        url: submissions.normalizedUrl,
        proposal: submissions.proposal,
        status: submissions.status,
        createdAt: submissions.createdAt,
      })
      .from(submissions)
      .where(eq(submissions.submitterUserId, userId)),
    // Prompt 61 P3.12: resources the member added to roadmaps.
    db
      .select({
        roadmapId: memberRoadmapListings.roadmapId,
        roadmapSlug: roadmaps.slug,
        listingId: memberRoadmapListings.listingId,
        listingSlug: listings.slug,
        createdAt: memberRoadmapListings.createdAt,
      })
      .from(memberRoadmapListings)
      .innerJoin(roadmaps, eq(roadmaps.id, memberRoadmapListings.roadmapId))
      .innerJoin(listings, eq(listings.id, memberRoadmapListings.listingId))
      .where(eq(memberRoadmapListings.userId, userId))
      .orderBy(memberRoadmapListings.createdAt),
  ]);

  const sessionIds = sessionRows.map((row) => row.id);
  const [scoreRows, turnRows, reportRowsBySession] = await Promise.all([
    db
      .select()
      .from(rubricScores)
      .where(eq(rubricScores.userId, userId))
      .orderBy(rubricScores.gradedAt, rubricScores.dimension),
    sessionIds.length
      ? db
          .select({
            sessionId: interviewTurns.sessionId,
            sequence: interviewTurns.sequence,
            role: interviewTurns.role,
            content: interviewTurns.content,
            createdAt: interviewTurns.createdAt,
          })
          .from(interviewTurns)
          .where(inArray(interviewTurns.sessionId, sessionIds))
          .orderBy(interviewTurns.sessionId, interviewTurns.sequence)
      : Promise.resolve([]),
    sessionIds.length
      ? db
          .select()
          .from(interviewReports)
          .where(inArray(interviewReports.sessionId, sessionIds))
      : Promise.resolve([]),
  ]);

  const saved = await describeFavorites(db, favoriteRows);
  const data = {
    format: ACCOUNT_EXPORT_FORMAT,
    version: ACCOUNT_EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    account: {
      id: userId,
      email: profile.email,
      name: profile.name,
      createdAt: profile.createdAt,
    },
    preferences: profile.preferences,
    notifications: await readNotificationPreferences(db, userId),
    // Prompt 67: saved jobs, with the job post and any stored resume lines.
    jobs: await exportJobs(db, userId),
    // Prompt 70 N-1.1: the member's own support requests and their thread
    // (author type only: staff identities are not member data).
    support: await exportSupport(db, userId),
    // Prompt 67 W.2: drills and every attempt, with the member's answers.
    ...(await exportDrills(db, userId)),
    // Prompt 67 R.12: AI-allowed rounds, with the member's findings and reports.
    ...(await exportRounds(db, userId)),
    // Prompt 68: flashcard marks (self-assessment only, no question text).
    flashcards: (
      await db
        .select({
          questionSlug: originalQuestions.slug,
          status: flashcardProgress.status,
          reviewCount: flashcardProgress.reviewCount,
          updatedAt: flashcardProgress.updatedAt,
        })
        .from(flashcardProgress)
        .innerJoin(
          originalQuestions,
          eq(originalQuestions.id, flashcardProgress.questionId),
        )
        .where(eq(flashcardProgress.userId, userId))
        .orderBy(desc(flashcardProgress.updatedAt), originalQuestions.slug)
    ).map((row) => ({ ...row, updatedAt: row.updatedAt.toISOString() })),
    // Prompt 67 V.4: the delivery ledger (no email content) and when the
    // member last read the saved-company policy notice.
    notificationDeliveries: (
      await db
        .select({
          category: notificationDeliveries.category,
          itemKey: notificationDeliveries.itemKey,
          channel: notificationDeliveries.channel,
          status: notificationDeliveries.status,
          attempts: notificationDeliveries.attempts,
          createdAt: notificationDeliveries.createdAt,
          updatedAt: notificationDeliveries.updatedAt,
        })
        .from(notificationDeliveries)
        .where(eq(notificationDeliveries.userId, userId))
        .orderBy(desc(notificationDeliveries.createdAt))
    ).map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    })),
    policyChangesSeenAt:
      (
        await db
          .select({ at: memberPreferences.policyChangesSeenAt })
          .from(memberPreferences)
          .where(eq(memberPreferences.userId, userId))
          .limit(1)
      )[0]?.at?.toISOString() ?? null,
    favorites: saved,
    roadmapAdditions: additionRows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
    roadmapProgress: progressRows.map((row) => ({
      roadmapId: row.roadmapId,
      title: row.title,
      slug: row.slug,
      completedNodeIds: row.completedNodeIds,
      updatedAt: row.updatedAt.toISOString(),
    })),
    interviews: sessionRows.map((row) => ({
      id: row.id,
      kind: row.kind,
      jobId: row.jobId,
      mode: row.mode,
      persona: row.persona,
      language: row.language,
      provider: row.provider,
      model: row.model,
      status: row.status,
      startedAt: row.startedAt.toISOString(),
      endedAt: iso(row.endedAt),
      transcript: turnRows
        .filter((turn) => turn.sessionId === row.id)
        .map((turn) => ({
          sequence: turn.sequence,
          role: turn.role,
          content: turn.content,
          createdAt: turn.createdAt.toISOString(),
        })),
      questionPlan: row.questionPlan,
      rubric: row.rubric,
      report:
        reportRowsBySession.find((report) => report.sessionId === row.id)
          ?.report ?? null,
    })),
    // Prompt 67: one row per graded dimension, with its quoted evidence.
    rubricHistory: scoreRows.map(({ userId: _owner, ...row }) => ({
      ...row,
      gradedAt: row.gradedAt.toISOString(),
    })),
    upvotes: upvoteRows.map((row) => ({
      listingId: row.listingId,
      createdAt: row.createdAt.toISOString(),
    })),
    itemReports: reportRows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
    submissions: submissionRows.map((row) => ({
      id: row.id,
      url: row.url,
      title: row.proposal.title,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
    })),
  };

  await audit(db, userId, "data_exported", requestId, {
    favorites: data.favorites.length,
    roadmapProgress: data.roadmapProgress.length,
    interviews: data.interviews.length,
    submissions: data.submissions.length,
  });
  return data;
}

// ── Deletion ────────────────────────────────────────────────────────────────

/**
 * Delete the member's account. The typed email must match. Personal data
 * cascades with the user row; the append-only role, moderation, and account
 * audit records stay without a user link. Submissions stay as moderation evidence
 * with the submitter identity removed.
 */
export async function deleteAccount(
  db: DB,
  userId: string,
  sessionEmail: string,
  input: { confirmEmail: string; requestId: string },
) {
  if (!matchesAccountEmail(input.confirmEmail, sessionEmail)) {
    throw new AccountError("BAD_REQUEST", "accountDeleteConfirmMismatch");
  }
  try {
    await db.transaction(async (tx) => {
      const [user] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, userId))
        .for("update");
      if (!user) throw new AccountError("NOT_FOUND", "notFound");
      const [counts] = (await tx
        .select({
          favorites: sql<number>`(select count(*)::int from ${favorites} where ${favorites.userId} = ${userId})`,
          interviews: sql<number>`(select count(*)::int from ${interviewSessions} where ${interviewSessions.userId} = ${userId})`,
        })
        .from(users)
        .where(eq(users.id, userId))) as [
        {
          favorites: number;
          interviews: number;
        },
      ];
      await audit(tx, userId, "account_deleted", input.requestId, {
        // The locked user row above guarantees this aggregate row exists.
        // Prompt 38 tests the actual ownership query instead of preserving an
        // unreachable zero fallback from the prompt-37 implementation.
        favorites: Number(counts.favorites),
        interviews: Number(counts.interviews),
      });
      // Keep public upvote counts truthful once the member's votes go.
      await tx
        .update(listings)
        .set({ upvotes: sql`greatest(${listings.upvotes} - 1, 0)` })
        .where(
          inArray(
            listings.id,
            tx
              .select({ id: listingUpvotes.listingId })
              .from(listingUpvotes)
              .where(eq(listingUpvotes.userId, userId)),
          ),
        );
      await tx
        .update(submissions)
        .set({ submitterDeletedAt: new Date(), submitterEmail: null })
        .where(eq(submissions.submitterUserId, userId));
      await tx.delete(users).where(eq(users.id, userId));
    });
  } catch (error) {
    if (error instanceof AccountError) throw error;
    const code =
      (error as { code?: string; cause?: { code?: string } }).cause?.code ??
      (error as { code?: string }).code;
    // A restricting reference (for example a staff verification record)
    // needs a person to resolve; nothing was deleted.
    if (code === "23503") {
      throw new AccountError("CONFLICT", "accountDeleteBlocked");
    }
    throw error;
  }
  return { deleted: true as const };
}
