import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { env } from "@/lib/env";
import { parseLocale } from "@/lib/i18n/config";
import {
  extractSupportReply,
  parseSupportToken,
  supportEmailIsAutomatic,
  supportReferences,
} from "@/lib/prepkit/support";
import {
  memberPreferences,
  memberRoles,
  supportDeliveries,
  supportEvents,
  supportMessages,
  supportReceipts,
  supportTickets,
  users,
} from "@/server/db/schema";
import { supportResend } from "@/server/email/support";
import {
  and,
  asc,
  count,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  sql,
} from "drizzle-orm";
import { z } from "zod";
import { authenticatedSupportSender } from "./inbound-auth";
import {
  type SupportDatabase,
  type Ticket,
  queueSupportDelivery,
  supportActorUsage,
  supportRow,
} from "./service";

// Authentication is documented by the API but not yet declared by resend 6.32.0.
// Parse the provider response explicitly; never trust Authentication-Results headers.
export const receivedSupportEmail = z.object({
  id: z.string(),
  from: z.string().max(1000),
  to: z.array(z.string()).max(100),
  cc: z.array(z.string()).nullable().optional(),
  received_for: z.array(z.string()).optional(),
  subject: z.string().max(1000),
  message_id: z.string().regex(/^<[^<>\s]{1,250}>$/),
  text: z.string().max(2_000_000).nullable(),
  html: z.string().max(2_000_000).nullable(),
  headers: z.record(z.string()).nullable(),
  authentication: z
    .object({
      dmarc: z.string(),
      spf: z.string().optional(),
      dkim: z.string().optional(),
    })
    .optional(),
});
export type ReceivedSupportEmail = z.infer<typeof receivedSupportEmail>;
export function mailbox(value: string): string | null {
  const address = (value.match(/<([^<>]+)>\s*$/)?.[1] ?? value)
    .trim()
    .toLowerCase();
  return z.string().email().safeParse(address).success ? address : null;
}
export function inboundPlainText(
  email: Pick<ReceivedSupportEmail, "text" | "html">,
) {
  // This result is always rendered as escaped plain text, never as HTML.
  const text = email.text?.trim()
    ? email.text
    : (email.html ?? "")
        .slice(0, 100000)
        .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
        .replace(/<(br\b[^>]*|\/p|\/div)>/gi, "\n")
        .replace(/<[^>]*>/g, "")
        .replace(/&nbsp;/gi, " ")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/&amp;/gi, "&");
  return extractSupportReply(text);
}
export async function appendSupportInbound(db: SupportDatabase, raw: unknown) {
  const parsed = receivedSupportEmail.safeParse(raw);
  if (!parsed.success) return { ignored: true };
  const email = parsed.data;
  const sender = mailbox(email.from);
  const inbox = env.SUPPORT_INBOX_EMAIL?.toLowerCase();
  const recipients = [
    ...email.to,
    ...(email.cc ?? []),
    ...(email.received_for ?? []),
  ].map(mailbox);
  if (
    !sender ||
    !inbox ||
    !recipients.includes(inbox) ||
    sender === inbox ||
    sender === mailbox(env.SUPPORT_FROM_EMAIL ?? "") ||
    supportEmailIsAutomatic(email.headers ?? {})
  )
    return { ignored: true };
  const body = inboundPlainText(email);
  if (!body) return { ignored: true };
  const senderHash = createHash("sha256").update(sender).digest("hex");
  const actorId = `email:${senderHash}`;
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`support-inbound:${email.message_id}`}))`,
    );
    const [duplicate] = await tx
      .select()
      .from(supportMessages)
      .where(eq(supportMessages.emailMessageId, email.message_id));
    const [outbound] = await tx
      .select()
      .from(supportDeliveries)
      .where(eq(supportDeliveries.emailMessageId, email.message_id));
    if (duplicate || outbound) return { ignored: true };
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${actorId}))`);
    const [usage] = await tx
      .select({ n: count() })
      .from(supportEvents)
      .where(
        and(
          eq(supportEvents.actorId, actorId),
          gte(supportEvents.createdAt, new Date(Date.now() - 3600000)),
        ),
      );
    if ((usage?.n ?? 30) >= 30) return { ignored: true };
    const token = parseSupportToken(email.subject);
    let ticket: Ticket | undefined;
    if (token)
      [ticket] = await tx
        .select()
        .from(supportTickets)
        .where(eq(supportTickets.publicId, token));
    if (!ticket) {
      const refs = supportReferences(email.headers ?? {});
      if (refs.length) {
        const messages = await tx
          .select()
          .from(supportMessages)
          .where(inArray(supportMessages.emailMessageId, refs));
        const deliveries = await tx
          .select()
          .from(supportDeliveries)
          .where(inArray(supportDeliveries.emailMessageId, refs));
        const id = refs
          .map(
            (ref) =>
              messages.find((m) => m.emailMessageId === ref)?.ticketId ??
              deliveries.find((d) => d.emailMessageId === ref)?.ticketId,
          )
          .find(Boolean);
        if (id)
          [ticket] = await tx
            .select()
            .from(supportTickets)
            .where(eq(supportTickets.id, id));
      }
    }
    const verified = authenticatedSupportSender(email);
    const [user] = verified
      ? await tx
          .select()
          .from(users)
          .where(sql`lower(${users.email}) = ${sender}`)
      : [];
    if (user)
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`support-actor:${user.id}`}))`,
      );
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('prepkit-role-authority'))`,
    );
    const [role] = user
      ? await tx
          .select()
          .from(memberRoles)
          .where(eq(memberRoles.userId, user.id))
      : [];
    const member = verified && ticket?.userEmail.toLowerCase() === sender;
    const staff =
      !member &&
      verified &&
      (role?.role === "admin" || role?.role === "moderator");
    // Unrelated or unverifiable senders get a separate triage thread, never access.
    const mismatched = Boolean(ticket && !member && !staff);
    if (mismatched) ticket = undefined;
    if (ticket)
      [ticket] = await tx
        .select()
        .from(supportTickets)
        .where(eq(supportTickets.id, ticket.id))
        .for("update");
    const linkedTicketId = ticket?.status === "closed" ? ticket.id : null;
    if (linkedTicketId) ticket = undefined;
    const created = !ticket;
    if (
      user &&
      !mismatched &&
      (await supportActorUsage(tx, user.id, created ? "create" : "reply")) >=
        (created ? 5 : 30)
    )
      return { ignored: true };
    if (!ticket) {
      const [createdUsage] = await tx
        .select({ n: count() })
        .from(supportEvents)
        .where(
          and(
            eq(supportEvents.actorId, actorId),
            eq(supportEvents.action, "inbound_create"),
            gte(supportEvents.createdAt, new Date(Date.now() - 3600000)),
          ),
        );
      if ((createdUsage?.n ?? 5) >= 5) return { ignored: true };
      const owner = verified && !mismatched && !staff ? user : undefined;
      const [pref] = owner
        ? await tx
            .select()
            .from(memberPreferences)
            .where(eq(memberPreferences.userId, owner.id))
        : [];
      const subject = email.subject
        .split("")
        .map((char) => (char.charCodeAt(0) < 32 ? " " : char))
        .join("")
        .trim()
        .slice(0, 120)
        .padEnd(5, ".");
      for (let i = 0; i < 5 && !ticket; i++)
        [ticket] = await tx
          .insert(supportTickets)
          .values({
            publicId: `PK-${randomBytes(4).toString("hex").toUpperCase()}`,
            userId: owner?.id ?? null,
            userEmail: sender,
            locale: parseLocale(pref?.locale ?? "en"),
            subject,
            category: "other",
          })
          .onConflictDoNothing({ target: supportTickets.publicId })
          .returning();
    }
    if (!ticket) throw new Error("support_public_id_collision");
    const authorType = staff && !created ? "staff" : "member";
    const message = await tx
      .insert(supportMessages)
      .values({
        ticketId: ticket.id,
        authorId: verified && !mismatched ? (user?.id ?? null) : null,
        authorType,
        source: "email",
        body,
        emailMessageId: email.message_id,
      })
      .returning()
      .then((rows) => supportRow(rows[0]));
    const updated = await tx
      .update(supportTickets)
      .set({
        status: authorType === "staff" ? "awaiting_member" : "awaiting_staff",
        lastMessageAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(supportTickets.id, ticket.id))
      .returning()
      .then((rows) => supportRow(rows[0]));
    await tx.insert(supportEvents).values({
      actorId: verified && !mismatched ? (user?.id ?? actorId) : actorId,
      requestId: email.message_id,
      ticketId: ticket.id,
      action: created ? "inbound_create" : "inbound_reply",
      inputHash: createHash("sha256").update(email.message_id).digest("hex"),
      changes: {
        verified,
        authorType,
        triage: !ticket.userId,
        ...(linkedTicketId ? { linkedTicketId } : {}),
      },
    });
    await queueSupportDelivery(
      tx,
      updated,
      message,
      created
        ? "created_inbox"
        : authorType === "staff"
          ? "staff_reply"
          : "member_reply",
    );
    if (created && ticket.userId)
      await queueSupportDelivery(tx, updated, message, "created_member");
    return { ignored: false, publicId: ticket.publicId };
  });
}
export async function acceptSupportWebhook(
  db: SupportDatabase,
  eventId: string,
  emailId: string,
) {
  await db
    .insert(supportReceipts)
    .values({ id: eventId, emailId })
    .onConflictDoNothing();
}
export async function processSupportInbound(
  db: SupportDatabase,
  options: {
    limit?: number;
    getEmail?: (id: string) => Promise<unknown>;
    now?: Date;
  } = {},
) {
  const now = options.now ?? new Date();
  let processed = 0;
  let failed = 0;
  const rows = await db.transaction(async (tx) => {
    const due = await tx
      .select()
      .from(supportReceipts)
      .where(
        and(
          isNull(supportReceipts.processedAt),
          lte(supportReceipts.nextAttemptAt, now),
        ),
      )
      .orderBy(asc(supportReceipts.createdAt))
      .limit(options.limit ?? 20)
      .for("update", { skipLocked: true });
    for (const row of due)
      await tx
        .update(supportReceipts)
        .set({
          attempts: row.attempts + 1,
          nextAttemptAt: new Date(now.getTime() + 300000),
        })
        .where(eq(supportReceipts.id, row.id));
    return due;
  });
  for (const row of rows)
    try {
      const email = options.getEmail
        ? await options.getEmail(row.emailId)
        : await supportResend()
            .emails.receiving.get(row.emailId)
            .then((result) => {
              if (result.error || !result.data)
                throw new Error("support_receive_failed");
              return result.data;
            });
      await appendSupportInbound(db, email);
      await db
        .update(supportReceipts)
        .set({ processedAt: new Date() })
        .where(eq(supportReceipts.id, row.id));
      processed++;
    } catch {
      console.warn("support_inbound_deferred", { receiptId: row.id });
      failed++;
    }
  return { processed, failed };
}
