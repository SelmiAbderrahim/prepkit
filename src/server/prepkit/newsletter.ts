import "server-only";

import { createHash } from "node:crypto";
import { and, eq, lt, sql } from "drizzle-orm";

import type { Locale } from "@/lib/i18n/config";
import {
  NEWSLETTER_CONFIRM_TTL_MS,
  NEWSLETTER_CONSENT_VERSION,
  NEWSLETTER_PENDING_RETENTION_MS,
  type NewsletterFrequency,
  type NewsletterSource,
  type NewsletterStatus,
} from "@/lib/prepkit/growth";
import type { DB } from "@/server/db/client";
import {
  newsletterConsentEvents,
  newsletterSubscribers,
} from "@/server/db/schema";
import { sendEmail } from "@/server/email";
import { maskEmail } from "@/server/email/redact";

import {
  signNewsletterToken,
  verifyNewsletterToken,
} from "./newsletter-tokens";

/**
 * Newsletter double opt-in (prompt 41). Consent is explicit, per address,
 * and never gates content. Responses to the public form are identical for
 * new, pending, confirmed, and unsubscribed addresses so the form cannot be
 * used to learn whether someone subscribed. Sends go out after commit and a
 * delivery failure never rolls back recorded consent.
 */

export class NewsletterError extends Error {
  constructor(readonly code: "BAD_REQUEST" | "NOT_FOUND") {
    super(`newsletter:${code}`);
  }
}

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

/** A repeat request inside this window does not send another email. */
export const NEWSLETTER_RESEND_COOLDOWN_MS = 5 * 60 * 1000;

export function hashNewsletterEmail(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

function appOrigin(): string {
  return (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(
    /\/+$/,
    "",
  );
}

/**
 * Public links for a subscriber. Page links carry the token in the URL
 * fragment, which browsers never send to a server or a referrer; only the
 * RFC 8058 endpoint, which mail providers POST to, uses a query value.
 */
export function newsletterLinks(input: {
  subscriberId: string;
  tokenVersion: number;
  locale: Locale;
  now: Date;
}) {
  const origin = appOrigin();
  const confirm = signNewsletterToken({
    p: "confirm",
    s: input.subscriberId,
    v: input.tokenVersion,
    e: Math.floor((input.now.getTime() + NEWSLETTER_CONFIRM_TTL_MS) / 1000),
  });
  const manage = signNewsletterToken({ p: "manage", s: input.subscriberId });
  return {
    confirmUrl: `${origin}/${input.locale}/newsletter/confirm#token=${confirm}`,
    manageUrl: `${origin}/${input.locale}/newsletter/preferences#token=${manage}`,
    unsubscribeUrl: `${origin}/${input.locale}/newsletter/unsubscribe#token=${manage}`,
    oneClickUnsubscribeUrl: `${origin}/api/prepkit/newsletter/unsubscribe?token=${encodeURIComponent(manage)}`,
    manageToken: manage,
  };
}

async function recordConsent(
  tx: Tx,
  row: { id: string; source: string; locale: string },
  action: "requested" | "confirmed" | "preferences_updated" | "unsubscribed",
  now: Date,
) {
  await tx.insert(newsletterConsentEvents).values({
    subscriberId: row.id,
    action,
    source: row.source,
    consentVersion: NEWSLETTER_CONSENT_VERSION,
    locale: row.locale,
    createdAt: now,
  });
}

export async function subscribeToNewsletter(
  database: DB,
  input: {
    email: string;
    locale: Locale;
    source: NewsletterSource;
    userId?: string | null;
    now?: Date;
  },
): Promise<{ status: "check_inbox" }> {
  const email = input.email.trim().toLowerCase();
  const emailHash = hashNewsletterEmail(email);
  const now = input.now ?? new Date();
  const send = await database.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`newsletter:${emailHash}`}))`,
    );
    const [existing] = await tx
      .select()
      .from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.emailHash, emailHash))
      .for("update");
    if (existing?.status === "confirmed") return null;
    if (
      existing?.status === "pending" &&
      existing.confirmationSentAt &&
      now.getTime() - existing.confirmationSentAt.getTime() <
        NEWSLETTER_RESEND_COOLDOWN_MS
    ) {
      return null;
    }
    const values = {
      email,
      status: "pending" as const,
      locale: input.locale,
      source: input.source,
      consentVersion: NEWSLETTER_CONSENT_VERSION,
      consentedAt: now,
      confirmationSentAt: now,
      confirmedAt: null,
      unsubscribedAt: null,
      userId: input.userId ?? existing?.userId ?? null,
      updatedAt: now,
    };
    const [row] = existing
      ? await tx
          .update(newsletterSubscribers)
          .set({ ...values, tokenVersion: existing.tokenVersion + 1 })
          .where(eq(newsletterSubscribers.id, existing.id))
          .returning()
      : await tx
          .insert(newsletterSubscribers)
          .values({ ...values, emailHash, createdAt: now })
          .returning();
    if (!row) throw new NewsletterError("BAD_REQUEST");
    await recordConsent(tx, row, "requested", now);
    return row;
  });
  if (send) {
    const links = newsletterLinks({
      subscriberId: send.id,
      tokenVersion: send.tokenVersion,
      locale: input.locale,
      now,
    });
    await sendEmail({
      kind: "newsletterConfirm",
      to: email,
      locale: input.locale,
      confirmUrl: links.confirmUrl,
      manageUrl: links.manageUrl,
      unsubscribeUrl: links.unsubscribeUrl,
      oneClickUnsubscribeUrl: links.oneClickUnsubscribeUrl,
    });
  }
  return { status: "check_inbox" };
}

export async function confirmNewsletter(
  database: DB,
  token: string,
  now: Date = new Date(),
): Promise<{ status: "confirmed"; manageToken: string }> {
  const payload = verifyNewsletterToken(token, "confirm", now);
  if (!payload) throw new NewsletterError("NOT_FOUND");
  return database.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.id, payload.s))
      .for("update");
    if (!row || row.tokenVersion !== payload.v) {
      throw new NewsletterError("NOT_FOUND");
    }
    const manageToken = signNewsletterToken({ p: "manage", s: row.id });
    if (row.status === "confirmed") return { status: "confirmed", manageToken };
    if (row.status !== "pending") throw new NewsletterError("NOT_FOUND");
    await tx
      .update(newsletterSubscribers)
      .set({ status: "confirmed", confirmedAt: now, updatedAt: now })
      .where(eq(newsletterSubscribers.id, row.id));
    await recordConsent(tx, row, "confirmed", now);
    return { status: "confirmed", manageToken };
  });
}

export type NewsletterManageState = {
  status: NewsletterStatus;
  frequency: NewsletterFrequency;
  locale: string;
  maskedEmail: string | null;
};

async function rowForManageToken(database: DB | Tx, token: string) {
  const payload = verifyNewsletterToken(token, "manage");
  if (!payload) throw new NewsletterError("NOT_FOUND");
  const [row] = await database
    .select()
    .from(newsletterSubscribers)
    .where(eq(newsletterSubscribers.id, payload.s))
    .limit(1);
  if (!row) throw new NewsletterError("NOT_FOUND");
  return row;
}

export async function newsletterManageState(
  database: DB,
  token: string,
): Promise<NewsletterManageState> {
  const row = await rowForManageToken(database, token);
  return {
    status: row.status,
    frequency: row.frequency,
    locale: row.locale,
    maskedEmail: row.email ? maskEmail(row.email) : null,
  };
}

export async function updateNewsletterPreferences(
  database: DB,
  input: { token: string; frequency: NewsletterFrequency; now?: Date },
): Promise<NewsletterManageState> {
  const now = input.now ?? new Date();
  return database.transaction(async (tx) => {
    const row = await rowForManageToken(tx, input.token);
    if (row.status === "unsubscribed") throw new NewsletterError("BAD_REQUEST");
    if (row.frequency !== input.frequency) {
      await tx
        .update(newsletterSubscribers)
        .set({ frequency: input.frequency, updatedAt: now })
        .where(eq(newsletterSubscribers.id, row.id));
      await recordConsent(tx, row, "preferences_updated", now);
    }
    return {
      status: row.status,
      frequency: input.frequency,
      locale: row.locale,
      maskedEmail: row.email ? maskEmail(row.email) : null,
    };
  });
}

/**
 * Idempotent unsubscribe. The address is cleared; its hash stays as a
 * suppression entry, and a single receipt is sent to the address that
 * was just removed.
 */
export async function unsubscribeNewsletter(
  database: DB,
  token: string,
  now: Date = new Date(),
): Promise<{ status: "unsubscribed" }> {
  const receipt = await database.transaction(async (tx) => {
    const payload = verifyNewsletterToken(token, "manage");
    if (!payload) throw new NewsletterError("NOT_FOUND");
    const [row] = await tx
      .select()
      .from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.id, payload.s))
      .for("update");
    if (!row) throw new NewsletterError("NOT_FOUND");
    if (row.status === "unsubscribed") return null;
    await tx
      .update(newsletterSubscribers)
      .set({
        status: "unsubscribed",
        email: null,
        unsubscribedAt: now,
        tokenVersion: row.tokenVersion + 1,
        updatedAt: now,
      })
      .where(eq(newsletterSubscribers.id, row.id));
    await recordConsent(tx, row, "unsubscribed", now);
    return row.status === "confirmed" && row.email
      ? { email: row.email, locale: row.locale as Locale }
      : null;
  });
  if (receipt) {
    await sendEmail({
      kind: "newsletterUnsubscribed",
      to: receipt.email,
      locale: receipt.locale,
      subscribeUrl: `${appOrigin()}/${receipt.locale}/newsletter`,
    });
  }
  return { status: "unsubscribed" };
}

/** Delete unconfirmed sign-ups older than the retention window. */
export async function purgeExpiredNewsletterRequests(
  database: DB,
  now: Date = new Date(),
): Promise<number> {
  const cutoff = new Date(now.getTime() - NEWSLETTER_PENDING_RETENTION_MS);
  const deleted = await database
    .delete(newsletterSubscribers)
    .where(
      and(
        eq(newsletterSubscribers.status, "pending"),
        lt(newsletterSubscribers.consentedAt, cutoff),
      ),
    )
    .returning({ id: newsletterSubscribers.id });
  return deleted.length;
}
