import "server-only";
import { env } from "@/lib/env";
import { parseLocale } from "@/lib/i18n/config";
import {
  supportDeliveries,
  supportMessages,
  supportTickets,
} from "@/server/db/schema";
import type { SupportDatabase } from "@/server/prepkit/support/service";
import { and, asc, desc, eq, isNull, lt, lte, ne } from "drizzle-orm";
import { createTranslator } from "next-intl";
import { Resend } from "resend";
import { liveEmailBlock } from "./guard";
import { escapeHtml, wrapHtml, wrapText } from "./templates/layout";

type Delivery = typeof supportDeliveries.$inferSelect;
export function supportResend() {
  return new Resend(env.RESEND_API_KEY || "re_not_configured");
}
export function verifySupportWebhook(payload: string, headers: Headers) {
  if (!env.RESEND_WEBHOOK_SECRET)
    throw new Error("support_webhook_unconfigured");
  return supportResend().webhooks.verify({
    payload,
    headers: {
      id: headers.get("svix-id") ?? "",
      timestamp: headers.get("svix-timestamp") ?? "",
      signature: headers.get("svix-signature") ?? "",
    },
    webhookSecret: env.RESEND_WEBHOOK_SECRET,
  });
}
export async function renderSupportEmail(
  ticket: {
    publicId: string;
    subject: string;
    userEmail: string;
    locale: string;
    category: string;
  },
  body: string,
  kind: Delivery["kind"],
) {
  const locale = parseLocale(ticket.locale);
  const messages = (await import(`../../../messages/${locale}.json`)).default;
  const t = createTranslator({
    locale,
    messages,
    namespace: "prepkit.support",
  });
  const member = kind === "created_member" || kind === "staff_reply";
  const intro =
    kind === "created_member"
      ? t("emailCopy.received")
      : kind === "staff_reply"
        ? t("emailCopy.staffReply")
        : kind === "created_inbox"
          ? t("emailCopy.newTicket")
          : t("emailCopy.followUp");
  const subject =
    kind === "created_member"
      ? t("emailCopy.confirmation", { id: ticket.publicId })
      : `${kind.endsWith("reply") ? "Re: " : ""}[${ticket.publicId}] ${ticket.subject}`;
  // Staff answer by replying to the email, so only a member gets a link.
  const link = member
    ? new URL(
        `/${locale}/member/support/${ticket.publicId}`,
        env.APP_URL ?? env.NEXT_PUBLIC_APP_URL,
      ).href
    : null;
  const linkText = link ? `\n\n${t("emailCopy.view")}: ${link}` : "";
  const linkHtml = link
    ? `<p style="margin-top:24px"><a href="${escapeHtml(link)}">${escapeHtml(t("emailCopy.view"))}</a></p>`
    : "";
  const details = member
    ? ""
    : `${t("email")}: ${ticket.userEmail}\n${t("category")}: ${t(`categories.${ticket.category}`)}\n`;
  const text = `${intro}\n\n${details}${body}${linkText}`;
  const input = {
    locale,
    preheader: intro,
    bodyText: text,
    footerText: t("emailCopy.footer"),
    bodyHtml: `<h1>${escapeHtml(subject)}</h1><p>${escapeHtml(intro)}</p><p style="white-space:pre-wrap">${escapeHtml(details)}</p><div style="white-space:pre-wrap;line-height:1.6">${escapeHtml(body)}</div>${linkHtml}`,
  };
  return { subject, html: wrapHtml(input), text: wrapText(input) };
}
export type SupportEmailEnvelope = {
  from: string;
  to: string;
  replyTo: string;
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
};
export type SupportSender = (
  envelope: SupportEmailEnvelope,
  key: string,
) => Promise<string>;
const send: SupportSender = async (envelope, key) => {
  if (!env.RESEND_API_KEY) throw new Error("support_email_unconfigured");
  if (liveEmailBlock(envelope.to)) throw new Error("support_email_blocked");
  const result = await supportResend().emails.send(envelope, {
    idempotencyKey: key,
  });
  if (result.error || !result.data)
    throw new Error("support_email_send_failed");
  return result.data.id;
};
/** Atomic leases keep workers from competing; delivery intent survives provider and process failure. */
export async function deliverSupportEmails(
  db: SupportDatabase,
  options: {
    ticketId?: string;
    limit?: number;
    sender?: SupportSender;
    now?: Date;
  } = {},
) {
  const now = options.now ?? new Date();
  let sent = 0;
  let failed = 0;
  const rows = await db.transaction(async (tx) => {
    const due = await tx
      .select()
      .from(supportDeliveries)
      .where(
        and(
          isNull(supportDeliveries.sentAt),
          ne(supportDeliveries.state, "failed"),
          lte(supportDeliveries.nextAttemptAt, now),
          options.ticketId
            ? eq(supportDeliveries.ticketId, options.ticketId)
            : undefined,
        ),
      )
      .orderBy(asc(supportDeliveries.createdAt))
      .limit(options.limit ?? 20)
      .for("update", { skipLocked: true });
    for (const row of due)
      await tx
        .update(supportDeliveries)
        .set({
          state: "sending",
          leaseUntil: new Date(now.getTime() + 300000),
          attempts: row.attempts + 1,
          nextAttemptAt: new Date(now.getTime() + 300000),
        })
        .where(eq(supportDeliveries.id, row.id));
    return due;
  });
  for (const row of rows) {
    try {
      if (
        row.firstAttemptAt &&
        now.getTime() - row.firstAttemptAt.getTime() >= 23 * 3600000
      ) {
        await db
          .update(supportDeliveries)
          .set({ state: "failed", leaseUntil: null })
          .where(eq(supportDeliveries.id, row.id));
        failed++;
        continue;
      }
      if (
        !env.SUPPORT_FROM_EMAIL ||
        !env.SUPPORT_INBOX_EMAIL ||
        (!options.sender && !env.RESEND_API_KEY)
      )
        throw new Error("support_email_unconfigured");
      const [ticket] = await db
        .select()
        .from(supportTickets)
        .where(eq(supportTickets.id, row.ticketId));
      const [message] = await db
        .select()
        .from(supportMessages)
        .where(eq(supportMessages.id, row.messageId));
      if (!ticket || !message) continue;
      const prior = await db
        .select({ id: supportMessages.emailMessageId })
        .from(supportMessages)
        .where(
          and(
            eq(supportMessages.ticketId, ticket.id),
            lt(supportMessages.createdAt, message.createdAt),
          ),
        )
        .orderBy(asc(supportMessages.createdAt))
        .limit(30);
      const outbound = await db
        .select({ id: supportDeliveries.emailMessageId })
        .from(supportDeliveries)
        .innerJoin(
          supportMessages,
          eq(supportDeliveries.messageId, supportMessages.id),
        )
        .where(
          and(
            eq(supportDeliveries.ticketId, ticket.id),
            lt(supportMessages.createdAt, message.createdAt),
          ),
        )
        .orderBy(desc(supportMessages.createdAt))
        .limit(30);
      const references = [
        ...new Set([...prior, ...outbound.reverse()].map((m) => m.id)),
      ].filter((id): id is string =>
        Boolean(id && /^<[^<>\s]{1,250}>$/.test(id)),
      );
      const headers: Record<string, string> = {
        "Message-ID": row.emailMessageId,
        "Auto-Submitted": "auto-generated",
        "X-Auto-Response-Suppress": "All",
      };
      if (references.length) {
        headers["In-Reply-To"] = references.at(-1) ?? "";
        headers.References = references.join(" ");
      }
      const member =
        row.kind === "created_member" || row.kind === "staff_reply";
      const envelope = {
        ...(await renderSupportEmail(ticket, message.body, row.kind)),
        from: env.SUPPORT_FROM_EMAIL,
        to: member ? ticket.userEmail : env.SUPPORT_INBOX_EMAIL,
        replyTo: member ? env.SUPPORT_INBOX_EMAIL : ticket.userEmail,
        headers,
      };
      const key = row.kind.startsWith("created")
        ? `ticket-${ticket.id}-${row.kind.replace("_", "-")}`
        : `message-${message.id}-${row.kind}`;
      await db
        .update(supportDeliveries)
        .set({ firstAttemptAt: row.firstAttemptAt ?? now })
        .where(eq(supportDeliveries.id, row.id));
      const providerId = await (options.sender ?? send)(envelope, key);
      await db
        .update(supportDeliveries)
        .set({ sentAt: now, providerId, state: "sent", leaseUntil: null })
        .where(eq(supportDeliveries.id, row.id));
      sent++;
    } catch {
      // Never log provider errors: they can contain addresses or body excerpts.
      console.warn("support_email_delivery_failed", { deliveryId: row.id });
      failed++;
      await db
        .update(supportDeliveries)
        .set({
          state: "pending",
          leaseUntil: null,
          nextAttemptAt: new Date(
            now.getTime() +
              Math.min(3600000, 60000 * 2 ** Math.min(row.attempts, 6)),
          ),
        })
        .where(eq(supportDeliveries.id, row.id));
    }
  }
  return { sent, failed };
}
