import "server-only";

import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  and,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  lte,
  or,
  sql,
} from "drizzle-orm";

import type { Locale } from "@/lib/i18n/config";
import type { ListingData } from "@/lib/prepkit/listings";
import { uniqueSlug } from "@/lib/prepkit/slugs";
import {
  type SubmissionKind,
  type SubmissionProposal,
  type SubmissionStatus,
  canTransitionSubmission,
  decodeSubmissionCursor,
  encodeSubmissionCursor,
  normalizeSubmissionUrl,
  submissionProposal,
} from "@/lib/prepkit/submissions";
import type { DB } from "@/server/db/client";
import {
  listings,
  memberPreferences,
  memberRoles,
  moderationEvents,
  submissions,
  users,
} from "@/server/db/schema";
import { sendEmail } from "@/server/email";
import {
  ListingError,
  createListingFromSubmission,
} from "@/server/prepkit/listings";
import { assertPublicSubmissionUrl } from "@/server/prepkit/submission-badges";

type Transaction = Parameters<Parameters<DB["transaction"]>[0]>[0];
/** Statuses that hold a URL for as long as the row keeps them. */
const REVIEW_DUPLICATE_STATUSES: SubmissionStatus[] = [
  "pending",
  "needs_changes",
];
/** Every open status, for the moderator's "same URL" context. */
const ACTIVE_DUPLICATE_STATUSES: SubmissionStatus[] = [
  "draft",
  ...REVIEW_DUPLICATE_STATUSES,
];
const EMAIL_VERIFICATION_MS = 30 * 60 * 1000;

export class SubmissionError extends Error {
  constructor(
    readonly code: "BAD_REQUEST" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT",
    readonly reason:
      | "validation"
      | "badge_required"
      | "badge_missing"
      | "duplicate"
      | "invalid_transition" = "validation",
  ) {
    super(`${code}:${reason}`);
  }
}

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function token(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * The listing or submission that already holds a URL. A guest draft holds it
 * only while its emailed code can still be used; once the code has expired
 * the draft can never be verified, so it must not block a new attempt.
 */
async function duplicateTarget(
  tx: Transaction,
  normalizedUrl: string,
  excludingSubmissionId?: string,
  now: Date = new Date(),
): Promise<
  | { targetType: "listing"; id: string; slug: string }
  | { targetType: "submission"; id: string; status: SubmissionStatus }
  | null
> {
  const existingListings = await tx
    .select({ id: listings.id, slug: listings.slug, url: listings.url })
    .from(listings);
  for (const listing of existingListings) {
    try {
      if (normalizeSubmissionUrl(listing.url) === normalizedUrl) {
        return { targetType: "listing", id: listing.id, slug: listing.slug };
      }
    } catch {
      // Older listings may be HTTP. Submission URLs are HTTPS-only, so those
      // records cannot be equal to a valid normalized submission URL.
    }
  }
  const active = await tx
    .select({ id: submissions.id, status: submissions.status })
    .from(submissions)
    .where(
      and(
        eq(submissions.normalizedUrl, normalizedUrl),
        or(
          inArray(submissions.status, REVIEW_DUPLICATE_STATUSES),
          and(
            eq(submissions.status, "draft"),
            or(
              isNull(submissions.emailVerificationExpiresAt),
              gt(submissions.emailVerificationExpiresAt, now),
            ),
          ),
        ),
        excludingSubmissionId
          ? sql`${submissions.id} <> ${excludingSubmissionId}`
          : undefined,
      ),
    )
    .limit(1);
  return active[0]
    ? {
        targetType: "submission",
        id: active[0].id,
        status: active[0].status,
      }
    : null;
}

export async function createSubmission(
  database: DB,
  input: {
    proposal: SubmissionProposal;
    listingKind: SubmissionKind;
    locale: Locale;
    member: { id: string; emailVerified: boolean } | null;
    email?: string;
    now?: Date;
    allowPrivateTestAddresses?: boolean;
  },
) {
  const parsed = submissionProposal.safeParse(input.proposal);
  if (!parsed.success) throw new SubmissionError("BAD_REQUEST");
  if (input.member && !input.member.emailVerified) {
    throw new SubmissionError("FORBIDDEN");
  }
  const email = input.member ? null : input.email?.trim().toLowerCase();
  if (!input.member && !email) throw new SubmissionError("BAD_REQUEST");
  if (input.listingKind !== "free_with_badge" && !parsed.data.disclosure) {
    throw new SubmissionError("BAD_REQUEST");
  }
  const normalizedUrl = normalizeSubmissionUrl(parsed.data.url);
  try {
    await assertPublicSubmissionUrl(normalizedUrl, {
      allowPrivateTestAddresses: input.allowPrivateTestAddresses,
    });
  } catch {
    throw new SubmissionError("BAD_REQUEST");
  }
  const statusToken = token();
  const verificationToken = input.member ? null : token();
  const now = input.now ?? new Date();
  const result = await database.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`submission:${normalizedUrl}`}))`,
    );
    const duplicate = await duplicateTarget(tx, normalizedUrl, undefined, now);
    if (
      duplicate?.targetType === "submission" &&
      duplicate.status === "draft" &&
      email &&
      verificationToken
    ) {
      // The same guest is sending the same URL again before confirming it
      // (a reload at the code step, or a lost email). Issue a fresh code on
      // their own draft instead of refusing them as a duplicate.
      const [own] = await tx
        .select({
          id: submissions.id,
          commercialReference: submissions.commercialReference,
        })
        .from(submissions)
        .where(
          and(
            eq(submissions.id, duplicate.id),
            eq(submissions.status, "draft"),
            eq(submissions.submitterEmail, email),
            isNull(submissions.submitterUserId),
            isNull(submissions.emailVerifiedAt),
          ),
        )
        .for("update");
      if (own) {
        await tx
          .update(submissions)
          .set({
            emailVerificationTokenHash: digest(verificationToken),
            emailVerificationExpiresAt: new Date(
              now.getTime() + EMAIL_VERIFICATION_MS,
            ),
            statusTokenHash: digest(statusToken),
            proposal: parsed.data,
            listingKind: input.listingKind,
            badgeStatus:
              input.listingKind === "free_with_badge"
                ? "pending"
                : "not_required",
            commercialReference:
              input.listingKind === "free_with_badge"
                ? null
                : (own.commercialReference ?? randomUUID()),
            locale: input.locale,
            updatedAt: now,
          })
          .where(eq(submissions.id, own.id));
        await tx.insert(moderationEvents).values({
          submissionId: own.id,
          actorKind: "submitter",
          action: "verification_reissued",
          fromStatus: "draft",
          toStatus: "draft",
        });
        return {
          kind: "created" as const,
          id: own.id,
          status: "draft" as const,
          statusToken,
          verificationSent: true,
        };
      }
    }
    if (duplicate) return { kind: "duplicate" as const, target: duplicate };
    const commercialReference =
      input.listingKind === "free_with_badge" ? null : randomUUID();
    const [created] = await tx
      .insert(submissions)
      .values({
        submitterUserId: input.member?.id ?? null,
        submitterEmail: email ?? null,
        emailVerifiedAt: input.member ? now : null,
        emailVerificationTokenHash: verificationToken
          ? digest(verificationToken)
          : null,
        emailVerificationExpiresAt: verificationToken
          ? new Date(now.getTime() + EMAIL_VERIFICATION_MS)
          : null,
        statusTokenHash: digest(statusToken),
        proposal: parsed.data,
        normalizedUrl,
        status: "draft",
        listingKind: input.listingKind,
        badgeStatus:
          input.listingKind === "free_with_badge" ? "pending" : "not_required",
        commercialReference,
        locale: input.locale,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: submissions.id });
    if (!created) throw new SubmissionError("CONFLICT");
    await tx.insert(moderationEvents).values({
      submissionId: created.id,
      actorUserId: input.member?.id ?? null,
      actorKind: "submitter",
      action: "created",
      toStatus: "draft",
    });
    if (input.member) {
      await tx
        .update(submissions)
        .set({
          status: "pending",
          updatedAt: now,
        })
        .where(eq(submissions.id, created.id));
      await tx.insert(moderationEvents).values({
        submissionId: created.id,
        actorUserId: input.member.id,
        actorKind: "submitter",
        action: "submitted",
        fromStatus: "draft",
        toStatus: "pending",
      });
    }
    return {
      kind: "created" as const,
      id: created.id,
      status: input.member ? ("pending" as const) : ("draft" as const),
      statusToken,
      verificationSent: Boolean(verificationToken),
    };
  });
  if (result.kind === "created" && verificationToken && email) {
    await sendEmail({
      kind: "submissionVerify",
      to: email,
      locale: input.locale,
      title: parsed.data.title,
      verificationCode: verificationToken,
    });
  }
  return result;
}

export async function verifyGuestSubmission(
  database: DB,
  verificationToken: string,
  now = new Date(),
) {
  return database.transaction(async (tx) => {
    const [submission] = await tx
      .select()
      .from(submissions)
      .where(
        eq(submissions.emailVerificationTokenHash, digest(verificationToken)),
      )
      .for("update");
    if (
      !submission ||
      submission.status !== "draft" ||
      !submission.submitterEmail ||
      !submission.emailVerificationExpiresAt ||
      submission.emailVerificationExpiresAt <= now
    ) {
      throw new SubmissionError("NOT_FOUND");
    }
    await tx
      .update(submissions)
      .set({
        status: "pending",
        emailVerifiedAt: now,
        emailVerificationTokenHash: null,
        emailVerificationExpiresAt: null,
        updatedAt: now,
      })
      .where(eq(submissions.id, submission.id));
    await tx.insert(moderationEvents).values({
      submissionId: submission.id,
      actorKind: "submitter",
      action: "email_verified",
      fromStatus: "draft",
      toStatus: "pending",
    });
    return { id: submission.id, status: "pending" as const };
  });
}

export async function submissionByStatusToken(database: DB, value: string) {
  const [submission] = await database
    .select({
      id: submissions.id,
      proposal: submissions.proposal,
      status: submissions.status,
      listingKind: submissions.listingKind,
      badgeStatus: submissions.badgeStatus,
      badgeLastCheckedAt: submissions.badgeLastCheckedAt,
      badgeReviewRequired: submissions.badgeReviewRequired,
      badgeVerifiedAt: submissions.badgeVerifiedAt,
      moderatorNotes: submissions.moderatorNotes,
      listingId: submissions.listingId,
      listingSlug: listings.slug,
      locale: submissions.locale,
      createdAt: submissions.createdAt,
      updatedAt: submissions.updatedAt,
    })
    .from(submissions)
    .leftJoin(listings, eq(listings.id, submissions.listingId))
    .where(eq(submissions.statusTokenHash, digest(value)))
    .limit(1);
  if (!submission) throw new SubmissionError("NOT_FOUND");
  return submission;
}

/**
 * Prompt 41: the public form's early duplicate hint. It reveals only what
 * is already public (an approved listing's slug and title) or that the URL
 * is already under review; never a submitter, token, or unpublished title.
 */
export async function submissionDuplicateHint(
  database: DB,
  url: string,
): Promise<
  | { kind: "listing"; slug: string; title: string }
  | { kind: "in_review" }
  | { kind: "none" }
> {
  let normalizedUrl: string;
  try {
    normalizedUrl = normalizeSubmissionUrl(url);
  } catch {
    return { kind: "none" };
  }
  const target = await database.transaction((tx) =>
    duplicateTarget(tx, normalizedUrl),
  );
  if (!target) return { kind: "none" };
  if (target.targetType === "submission") return { kind: "in_review" };
  const [listing] = await database
    .select({
      slug: listings.slug,
      title: listings.title,
      status: listings.status,
    })
    .from(listings)
    .where(eq(listings.id, target.id))
    .limit(1);
  return listing?.status === "approved"
    ? { kind: "listing", slug: listing.slug, title: listing.title }
    : { kind: "in_review" };
}

export async function resubmitSubmission(
  database: DB,
  input: { statusToken: string; proposal: SubmissionProposal; now?: Date },
) {
  const parsed = submissionProposal.safeParse(input.proposal);
  if (!parsed.success) throw new SubmissionError("BAD_REQUEST");
  const normalizedUrl = normalizeSubmissionUrl(parsed.data.url);
  const now = input.now ?? new Date();
  return database.transaction(async (tx) => {
    const [submission] = await tx
      .select()
      .from(submissions)
      .where(eq(submissions.statusTokenHash, digest(input.statusToken)))
      .for("update");
    if (!submission) throw new SubmissionError("NOT_FOUND");
    // A draft enters review by confirming its emailed code, never by a
    // resubmission; only a request for changes can be sent again.
    if (
      submission.status === "draft" ||
      !canTransitionSubmission(submission.status, "pending")
    ) {
      throw new SubmissionError("BAD_REQUEST", "invalid_transition");
    }
    const duplicate = await duplicateTarget(
      tx,
      normalizedUrl,
      submission.id,
      now,
    );
    if (duplicate) return { kind: "duplicate" as const, target: duplicate };
    await tx
      .update(submissions)
      .set({
        proposal: parsed.data,
        normalizedUrl,
        status: "pending",
        moderatorNotes: null,
        decision: null,
        decidedBy: null,
        decidedAt: null,
        badgeStatus:
          submission.listingKind === "free_with_badge"
            ? "pending"
            : "not_required",
        badgeLastCheckedAt: null,
        badgeNextCheckAt: null,
        badgeFailureReason: null,
        badgeReviewRequired: false,
        updatedAt: now,
      })
      .where(eq(submissions.id, submission.id));
    await tx.insert(moderationEvents).values({
      submissionId: submission.id,
      actorKind: "submitter",
      action: "resubmitted",
      fromStatus: submission.status,
      toStatus: "pending",
    });
    return {
      kind: "updated" as const,
      id: submission.id,
      status: "pending" as const,
    };
  });
}

export async function moderationQueue(
  database: DB,
  input: {
    status?: SubmissionStatus;
    listingKind?: SubmissionKind;
    olderThanHours?: number;
    limit: number;
    cursor?: string;
  },
) {
  let cursor: ReturnType<typeof decodeSubmissionCursor> | undefined;
  try {
    cursor = input.cursor ? decodeSubmissionCursor(input.cursor) : undefined;
  } catch {
    throw new SubmissionError("BAD_REQUEST");
  }
  const age =
    input.olderThanHours === undefined
      ? undefined
      : new Date(Date.now() - input.olderThanHours * 60 * 60 * 1000);
  const rows = await database
    .select({
      id: submissions.id,
      submitterUserId: submissions.submitterUserId,
      submitterEmail: submissions.submitterEmail,
      emailVerifiedAt: submissions.emailVerifiedAt,
      submitterDeletedAt: submissions.submitterDeletedAt,
      proposal: submissions.proposal,
      normalizedUrl: submissions.normalizedUrl,
      status: submissions.status,
      listingKind: submissions.listingKind,
      badgeStatus: submissions.badgeStatus,
      badgeLastCheckedAt: submissions.badgeLastCheckedAt,
      badgeReviewRequired: submissions.badgeReviewRequired,
      commercialReference: submissions.commercialReference,
      createdAt: submissions.createdAt,
      updatedAt: submissions.updatedAt,
    })
    .from(submissions)
    .where(
      and(
        input.status ? eq(submissions.status, input.status) : undefined,
        input.listingKind
          ? eq(submissions.listingKind, input.listingKind)
          : undefined,
        age ? lte(submissions.createdAt, age) : undefined,
        cursor
          ? or(
              lt(submissions.createdAt, cursor.createdAt),
              and(
                eq(submissions.createdAt, cursor.createdAt),
                lt(submissions.id, cursor.id),
              ),
            )
          : undefined,
      ),
    )
    .orderBy(desc(submissions.createdAt), desc(submissions.id))
    .limit(input.limit + 1);
  const hasMore = rows.length > input.limit;
  const page = hasMore ? rows.slice(0, input.limit) : rows;
  const items = await withModerationEvidence(database, page);
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      hasMore && last
        ? encodeSubmissionCursor({ createdAt: last.createdAt, id: last.id })
        : null,
  };
}

const MAX_DUPLICATE_HINTS = 5;

type DuplicateHint =
  | { targetType: "listing"; id: string; slug: string }
  | { targetType: "submission"; id: string; status: SubmissionStatus };

/**
 * Moderator-only evidence for a queue page: bounded duplicate hints and a
 * deliberately narrow submitter context. The submitter's email, user id,
 * status token and verification token never leave this function.
 */
async function withModerationEvidence<
  T extends {
    id: string;
    normalizedUrl: string;
    submitterUserId: string | null;
    submitterEmail: string | null;
    emailVerifiedAt: Date | null;
    submitterDeletedAt: Date | null;
  },
>(database: DB, page: T[]) {
  if (page.length === 0) return [];
  const urls = [...new Set(page.map((row) => row.normalizedUrl))];
  const listingHints = new Map<string, DuplicateHint[]>();
  for (const listing of await database
    .select({ id: listings.id, slug: listings.slug, url: listings.url })
    .from(listings)) {
    let normalized: string;
    try {
      normalized = normalizeSubmissionUrl(listing.url);
    } catch {
      continue; // HTTP-only legacy listings cannot match an HTTPS submission.
    }
    if (!urls.includes(normalized)) continue;
    const hints = listingHints.get(normalized) ?? [];
    hints.push({ targetType: "listing", id: listing.id, slug: listing.slug });
    listingHints.set(normalized, hints);
  }
  const activeSubmissions = await database
    .select({
      id: submissions.id,
      status: submissions.status,
      normalizedUrl: submissions.normalizedUrl,
    })
    .from(submissions)
    .where(
      and(
        inArray(submissions.normalizedUrl, urls),
        inArray(submissions.status, ACTIVE_DUPLICATE_STATUSES),
      ),
    )
    .orderBy(desc(submissions.createdAt), desc(submissions.id));

  const userIds = [
    ...new Set(
      page.flatMap((row) => (row.submitterUserId ? [row.submitterUserId] : [])),
    ),
  ];
  const accounts = new Map(
    (userIds.length
      ? await database
          .select({ id: users.id, emailVerified: users.emailVerified })
          .from(users)
          .where(inArray(users.id, userIds))
      : []
    ).map((user) => [user.id, user.emailVerified]),
  );
  const emails = [
    ...new Set(
      page.flatMap((row) =>
        !row.submitterUserId && row.submitterEmail ? [row.submitterEmail] : [],
      ),
    ),
  ];
  const history = new Map<
    string,
    { total: number; approved: number; rejected: number }
  >();
  const addHistory = (key: string, status: SubmissionStatus, count: number) => {
    const entry = history.get(key) ?? { total: 0, approved: 0, rejected: 0 };
    entry.total += count;
    if (status === "approved") entry.approved += count;
    if (status === "rejected") entry.rejected += count;
    history.set(key, entry);
  };
  if (userIds.length) {
    for (const row of await database
      .select({
        userId: submissions.submitterUserId,
        status: submissions.status,
        count: sql<number>`count(*)::int`,
      })
      .from(submissions)
      .where(inArray(submissions.submitterUserId, userIds))
      .groupBy(submissions.submitterUserId, submissions.status)) {
      if (row.userId) addHistory(`user:${row.userId}`, row.status, row.count);
    }
  }
  if (emails.length) {
    for (const row of await database
      .select({
        email: submissions.submitterEmail,
        status: submissions.status,
        count: sql<number>`count(*)::int`,
      })
      .from(submissions)
      .where(
        and(
          inArray(submissions.submitterEmail, emails),
          sql`${submissions.submitterUserId} is null`,
        ),
      )
      .groupBy(submissions.submitterEmail, submissions.status)) {
      if (row.email) addHistory(`email:${row.email}`, row.status, row.count);
    }
  }

  return page.map(
    ({
      submitterUserId,
      submitterEmail,
      emailVerifiedAt,
      submitterDeletedAt,
      ...row
    }) => {
      const duplicateHints: DuplicateHint[] = [
        ...(listingHints.get(row.normalizedUrl) ?? []),
        ...activeSubmissions
          .filter(
            (other) =>
              other.normalizedUrl === row.normalizedUrl && other.id !== row.id,
          )
          .map((other) => ({
            targetType: "submission" as const,
            id: other.id,
            status: other.status,
          })),
      ].slice(0, MAX_DUPLICATE_HINTS);
      const historyKey = submitterUserId
        ? `user:${submitterUserId}`
        : submitterEmail
          ? `email:${submitterEmail}`
          : null;
      const kind: "member" | "guest" | "deleted" = submitterDeletedAt
        ? "deleted"
        : submitterUserId
          ? "member"
          : "guest";
      return {
        ...row,
        duplicateHints,
        submitterContext: {
          kind,
          emailVerified:
            kind === "member"
              ? (accounts.get(submitterUserId as string) ?? false)
              : emailVerifiedAt !== null,
          emailVerifiedAt: kind === "guest" ? emailVerifiedAt : null,
          history: (historyKey && history.get(historyKey)) || {
            total: 0,
            approved: 0,
            rejected: 0,
          },
        },
      };
    },
  );
}

async function recipientFor(
  tx: Transaction,
  submission: typeof submissions.$inferSelect,
) {
  if (submission.submitterUserId) {
    // Prompt 37: a member may turn off review emails in account settings.
    const [preference] = await tx
      .select({ submissionEmails: memberPreferences.submissionEmails })
      .from(memberPreferences)
      .where(eq(memberPreferences.userId, submission.submitterUserId))
      .limit(1);
    if (preference && !preference.submissionEmails) return null;
  }
  if (submission.submitterEmail) return submission.submitterEmail;
  if (!submission.submitterUserId) return null;
  const [user] = await tx
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, submission.submitterUserId))
    .limit(1);
  return user?.email ?? null;
}

async function nextListingSlug(
  tx: Transaction,
  title: string,
): Promise<string> {
  const occupied = new Set(
    (await tx.select({ slug: listings.slug }).from(listings)).map(
      (row) => row.slug,
    ),
  );
  return uniqueSlug(title, occupied);
}

function listingDataFromSubmission(
  proposal: SubmissionProposal,
  kind: SubmissionKind,
  slug: string,
  now: Date,
): ListingData {
  return {
    slug,
    title: proposal.title,
    description: proposal.description,
    url: normalizeSubmissionUrl(proposal.url),
    type: proposal.type,
    difficulty: proposal.difficulty,
    priceModel: proposal.priceModel,
    priceMinor: proposal.priceMinor,
    currency: proposal.currency,
    featured: false,
    sponsored: kind !== "free_with_badge",
    disclosure: kind === "free_with_badge" ? null : proposal.disclosure,
    promotionEndsAt: null,
    sourceRepo: null,
    sourceCommit: null,
    license: null,
    lastSynced: now.toISOString(),
    contentMode: "original",
    attribution: {
      sourceUrl: normalizeSubmissionUrl(proposal.url),
      party: proposal.publisherName,
      notice: "",
      licenseSnapshotHash: null,
      acquisitionMethod: "submission",
      contentHash: digest(JSON.stringify(proposal)),
      modificationNote: "",
      section: "directory",
    },
    categories: proposal.categories,
    tags: proposal.tags,
    roles: proposal.roles,
    languages: proposal.languages,
  };
}

export async function decideSubmission(
  database: DB,
  input: {
    id: string;
    actorId: string;
    decision: "approved" | "rejected" | "needs_changes";
    notes: string | null;
    idempotencyKey: string;
    now?: Date;
  },
) {
  if (
    (input.decision === "rejected" || input.decision === "needs_changes") &&
    !input.notes?.trim()
  ) {
    throw new SubmissionError("BAD_REQUEST");
  }
  const requestKey = digest(input.idempotencyKey);
  const requestHash = digest(JSON.stringify({ ...input, now: undefined }));
  const now = input.now ?? new Date();
  const result = await database
    .transaction(async (tx) => {
      const [actor] = await tx
        .select({ role: memberRoles.role })
        .from(memberRoles)
        .where(eq(memberRoles.userId, input.actorId))
        .for("share");
      if (actor?.role !== "moderator" && actor?.role !== "admin") {
        throw new SubmissionError("FORBIDDEN");
      }
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`submission-decision:${input.actorId}:${requestKey}`}))`,
      );
      const [replay] = await tx
        .select()
        .from(moderationEvents)
        .where(
          and(
            eq(moderationEvents.actorUserId, input.actorId),
            eq(moderationEvents.requestKey, requestKey),
          ),
        )
        .limit(1);
      if (replay) {
        if (replay.requestHash !== requestHash) {
          throw new SubmissionError("CONFLICT");
        }
        const [current] = await tx
          .select({
            id: submissions.id,
            status: submissions.status,
            listingId: submissions.listingId,
          })
          .from(submissions)
          .where(eq(submissions.id, replay.submissionId));
        if (!current) throw new SubmissionError("NOT_FOUND");
        return {
          ...current,
          replayed: true,
          email: null,
          locale: "en" as Locale,
          title: "",
        };
      }
      const [submission] = await tx
        .select()
        .from(submissions)
        .where(eq(submissions.id, input.id))
        .for("update");
      if (!submission) throw new SubmissionError("NOT_FOUND");
      if (!canTransitionSubmission(submission.status, input.decision)) {
        throw new SubmissionError("BAD_REQUEST", "invalid_transition");
      }
      let listingId: string | null = null;
      if (input.decision === "approved") {
        // Prompt 41 applies the prompt 06 lock: approval is free and never
        // depends on a badge or link. Approved free submitters may add the
        // optional badge afterwards from their private status page.
        if (
          submission.listingKind !== "free_with_badge" &&
          (!submission.commercialReference || !submission.proposal.disclosure)
        ) {
          throw new SubmissionError("BAD_REQUEST");
        }
        const slug = await nextListingSlug(tx, submission.proposal.title);
        const listing = await createListingFromSubmission(tx, {
          actorId: input.actorId,
          submissionId: submission.id,
          submittedBy: submission.submitterUserId,
          reason: input.notes?.trim() || "Approved community submission",
          data: listingDataFromSubmission(
            submission.proposal,
            submission.listingKind,
            slug,
            now,
          ),
        });
        listingId = listing.id;
      }
      await tx
        .update(submissions)
        .set({
          status: input.decision,
          moderatorNotes: input.notes?.trim() || null,
          decision: input.decision,
          decidedBy: input.actorId,
          decidedAt: now,
          listingId,
          badgeNextCheckAt:
            input.decision === "approved" &&
            submission.listingKind === "free_with_badge" &&
            submission.badgeVerifiedAt
              ? new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
              : input.decision === "approved"
                ? null
                : submission.badgeNextCheckAt,
          updatedAt: now,
        })
        .where(eq(submissions.id, submission.id));
      await tx.insert(moderationEvents).values({
        submissionId: submission.id,
        actorUserId: input.actorId,
        actorKind: actor.role,
        action: input.decision,
        fromStatus: submission.status,
        toStatus: input.decision,
        notes: input.notes?.trim() || null,
        requestKey,
        requestHash,
        metadata: listingId ? { listingId } : {},
      });
      return {
        id: submission.id,
        status: input.decision,
        listingId,
        replayed: false,
        email: await recipientFor(tx, submission),
        locale: submission.locale as Locale,
        title: submission.proposal.title,
      };
    })
    .catch((error) => {
      if (error instanceof SubmissionError) throw error;
      if (error instanceof ListingError) {
        throw new SubmissionError(error.code, "validation");
      }
      const code =
        (error as { code?: string; cause?: { code?: string } }).cause?.code ??
        (error as { code?: string }).code;
      if (code === "23505" || code === "40001" || code === "40P01") {
        throw new SubmissionError("CONFLICT");
      }
      if (code === "23514" || code === "23503") {
        throw new SubmissionError("BAD_REQUEST");
      }
      throw error;
    });
  if (!result.replayed && result.email) {
    await sendEmail({
      kind: "submissionDecision",
      to: result.email,
      locale: result.locale,
      title: result.title,
      decision: input.decision,
      notes: input.notes?.trim() || null,
    });
  }
  return {
    id: result.id,
    status: result.status,
    listingId: result.listingId,
    replayed: result.replayed,
  };
}
