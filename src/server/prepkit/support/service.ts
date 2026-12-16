import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { env } from "@/lib/env";
import { parseLocale } from "@/lib/i18n/config";
import {
  supportCreate,
  supportReply,
  supportStatusAfter,
} from "@/lib/prepkit/support";
import type { db as defaultDb } from "@/server/db/client";
import {
  memberPreferences,
  memberRoles,
  supportDeliveries,
  supportEvents,
  supportMessages,
  supportTickets,
  users,
} from "@/server/db/schema";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  or,
  sql,
} from "drizzle-orm";
import type { z } from "zod";
export type SupportDatabase = typeof defaultDb;
export type SupportTx = Parameters<
  Parameters<SupportDatabase["transaction"]>[0]
>[0];
export type Ticket = typeof supportTickets.$inferSelect;
export class SupportError extends Error {
  constructor(
    readonly code:
      | "NOT_FOUND"
      | "FORBIDDEN"
      | "CONFLICT"
      | "TOO_MANY_REQUESTS"
      | "BAD_REQUEST",
    readonly key = "supportFailed",
  ) {
    super(key);
  }
}
export async function assertSupportStaff(
  db: Pick<SupportDatabase, "select" | "execute">,
  actorId: string,
) {
  await db.execute(
    sql`select pg_advisory_xact_lock(hashtext('prepkit-role-authority'))`,
  );
  const [row] = await db
    .select()
    .from(memberRoles)
    .where(eq(memberRoles.userId, actorId));
  if (row?.role !== "admin" && row?.role !== "moderator")
    throw new SupportError("FORBIDDEN");
}
export async function queueSupportDelivery(
  tx: SupportTx,
  ticket: Ticket,
  message: typeof supportMessages.$inferSelect,
  kind: typeof supportDeliveries.$inferInsert.kind,
) {
  const id = randomUUID();
  const emailMessageId = `<support-${id}@${new URL(env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").hostname}>`;
  await tx.insert(supportDeliveries).values({
    id,
    ticketId: ticket.id,
    messageId: message.id,
    kind,
    emailMessageId,
  });
  // The first outbound ID is also accessible via the requested message field.
  if (message.source === "web" && !message.emailMessageId)
    await tx
      .update(supportMessages)
      .set({ emailMessageId })
      .where(
        and(
          eq(supportMessages.id, message.id),
          isNull(supportMessages.emailMessageId),
        ),
      );
}
export async function supportActorUsage(
  tx: SupportTx,
  actorId: string,
  action: string,
): Promise<number> {
  const inboundAction =
    action === "create"
      ? "inbound_create"
      : action === "reply"
        ? "inbound_reply"
        : action;
  const [row] = await tx
    .select({ n: count() })
    .from(supportEvents)
    .innerJoin(supportTickets, eq(supportTickets.id, supportEvents.ticketId))
    .where(
      and(
        inArray(supportEvents.action, [action, inboundAction]),
        or(
          eq(supportEvents.actorId, actorId),
          and(
            eq(supportTickets.userId, actorId),
            eq(supportEvents.action, inboundAction),
            sql`${supportEvents.changes}->>'authorType' = 'member'`,
          ),
        ),
        gte(supportEvents.createdAt, new Date(Date.now() - 3600000)),
      ),
    );
  return row?.n ?? 0;
}
async function actorLimit(
  tx: SupportTx,
  actorId: string,
  action: string,
  limit: number,
) {
  const usage = await supportActorUsage(tx, actorId, action);
  if (usage >= limit)
    throw new SupportError(
      "TOO_MANY_REQUESTS",
      action === "create" ? "supportCreateLimit" : "supportReplyLimit",
    );
}
async function mutation(
  db: SupportDatabase,
  actorId: string,
  input: { requestId: string },
  action: string,
  staff: boolean,
  fn: (
    tx: SupportTx,
  ) => Promise<{ ticket: Ticket; changes?: Record<string, unknown> }>,
) {
  const inputHash = createHash("sha256")
    .update(JSON.stringify({ action, input }))
    .digest("hex");
  return db.transaction(async (tx) => {
    // Actor serialization makes accepted-write limits and request replay atomic.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`support-actor:${actorId}`}))`,
    );
    if (staff) await assertSupportStaff(tx, actorId);
    const [prior] = await tx
      .select()
      .from(supportEvents)
      .where(
        and(
          eq(supportEvents.actorId, actorId),
          eq(supportEvents.requestId, input.requestId),
        ),
      );
    if (prior) {
      if (prior.inputHash !== inputHash)
        throw new SupportError("CONFLICT", "supportConflict");
      const [ticket] = await tx
        .select()
        .from(supportTickets)
        .where(eq(supportTickets.id, prior.ticketId));
      if (!ticket || (!staff && ticket.userId !== actorId))
        throw new SupportError("NOT_FOUND");
      return ticket;
    }
    await actorLimit(
      tx,
      actorId,
      action,
      action === "create" ? 5 : action === "reply" ? 30 : 60,
    );
    const { ticket, changes } = await fn(tx);
    await tx.insert(supportEvents).values({
      actorId,
      requestId: input.requestId,
      ticketId: ticket.id,
      action,
      inputHash,
      changes: changes ?? { status: ticket.status },
    });
    return ticket;
  });
}
export async function createSupportTicket(
  db: SupportDatabase,
  actorId: string,
  raw: z.input<typeof supportCreate>,
) {
  const input = supportCreate.parse(raw);
  return mutation(db, actorId, input, "create", false, async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, actorId));
    if (!user) throw new SupportError("NOT_FOUND");
    const [pref] = await tx
      .select()
      .from(memberPreferences)
      .where(eq(memberPreferences.userId, actorId));
    let ticket: Ticket | undefined;
    for (let i = 0; i < 5 && !ticket; i++)
      [ticket] = await tx
        .insert(supportTickets)
        .values({
          publicId: `PK-${randomBytes(4).toString("hex").toUpperCase()}`,
          userId: actorId,
          userEmail: user.email,
          locale: parseLocale(pref?.locale ?? input.locale),
          subject: input.subject,
          category: input.category,
        })
        .onConflictDoNothing({ target: supportTickets.publicId })
        .returning();
    if (!ticket) throw new SupportError("CONFLICT");
    const message = await tx
      .insert(supportMessages)
      .values({
        ticketId: ticket.id,
        authorId: actorId,
        authorType: "member",
        body: input.body,
        source: "web",
      })
      .returning()
      .then((rows) => supportRow(rows[0]));
    await queueSupportDelivery(tx, ticket, message, "created_inbox");
    await queueSupportDelivery(tx, ticket, message, "created_member");
    return { ticket };
  });
}
async function lockedTicket(
  tx: SupportTx,
  actorId: string,
  publicId: string,
  staff = false,
) {
  const [ticket] = await tx
    .select()
    .from(supportTickets)
    .where(
      and(
        eq(supportTickets.publicId, publicId),
        staff ? undefined : eq(supportTickets.userId, actorId),
      ),
    )
    .for("update");
  if (!ticket) throw new SupportError("NOT_FOUND", "supportNotFound");
  return ticket;
}
export async function replySupportTicket(
  db: SupportDatabase,
  actorId: string,
  raw: z.input<typeof supportReply>,
  staff = false,
) {
  const input = supportReply.parse(raw);
  return mutation(db, actorId, input, "reply", staff, async (tx) => {
    const ticket = await lockedTicket(tx, actorId, input.publicId, staff);
    if (ticket.status === "closed")
      throw new SupportError("CONFLICT", "supportClosed");
    const message = await tx
      .insert(supportMessages)
      .values({
        ticketId: ticket.id,
        authorId: actorId,
        authorType: staff ? "staff" : "member",
        body: input.body,
        source: "web",
      })
      .returning()
      .then((rows) => supportRow(rows[0]));
    const updated = await tx
      .update(supportTickets)
      .set({
        status: supportStatusAfter(ticket.status, staff ? "staff" : "member"),
        lastMessageAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(supportTickets.id, ticket.id))
      .returning()
      .then((rows) => supportRow(rows[0]));
    await queueSupportDelivery(
      tx,
      updated,
      message,
      staff ? "staff_reply" : "member_reply",
    );
    return { ticket: updated };
  });
}
export async function resolveSupportTicket(
  db: SupportDatabase,
  actorId: string,
  input: { publicId: string; requestId: string },
) {
  return mutation(db, actorId, input, "resolve", false, async (tx) => {
    const ticket = await lockedTicket(tx, actorId, input.publicId);
    if (ticket.status === "closed")
      throw new SupportError("CONFLICT", "supportClosed");
    const updated = await tx
      .update(supportTickets)
      .set({ status: "resolved", updatedAt: new Date() })
      .where(eq(supportTickets.id, ticket.id))
      .returning()
      .then((rows) => supportRow(rows[0]));
    return { ticket: updated };
  });
}
export async function getSupportTicket(
  db: SupportDatabase,
  actorId: string,
  publicId: string,
  staff = false,
) {
  if (staff) {
    const [role] = await db
      .select()
      .from(memberRoles)
      .where(eq(memberRoles.userId, actorId));
    if (!role || !["moderator", "admin"].includes(role.role))
      throw new SupportError("FORBIDDEN");
  }
  const [ticket] = await db
    .select()
    .from(supportTickets)
    .where(
      and(
        eq(supportTickets.publicId, publicId),
        staff ? undefined : eq(supportTickets.userId, actorId),
      ),
    );
  if (!ticket) throw new SupportError("NOT_FOUND", "supportNotFound");
  const messages = await db
    .select()
    .from(supportMessages)
    .where(eq(supportMessages.ticketId, ticket.id))
    .orderBy(asc(supportMessages.createdAt), asc(supportMessages.id));
  const [member] =
    staff && ticket.userId
      ? await db
          .select({ createdAt: users.createdAt })
          .from(users)
          .where(eq(users.id, ticket.userId))
      : [];
  return { ticket, messages, accountCreatedAt: member?.createdAt ?? null };
}
export function listSupportTickets(
  db: SupportDatabase,
  actorId: string,
  page = 0,
) {
  return db
    .select()
    .from(supportTickets)
    .where(eq(supportTickets.userId, actorId))
    .orderBy(desc(supportTickets.lastMessageAt), desc(supportTickets.id))
    .limit(50)
    .offset(page * 50);
}
export function supportRow<T>(row: T | undefined): T {
  if (!row) throw new SupportError("CONFLICT");
  return row;
}
