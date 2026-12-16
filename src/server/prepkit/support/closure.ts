import "server-only";
import { randomUUID } from "node:crypto";
import { supportEvents, supportTickets } from "@/server/db/schema";
import { and, inArray, lte } from "drizzle-orm";
import type { SupportDatabase } from "./service";
export async function closeInactiveSupportTickets(
  db: SupportDatabase,
  now = new Date(),
): Promise<number> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .update(supportTickets)
      .set({ status: "closed", updatedAt: now })
      .where(
        and(
          inArray(supportTickets.status, ["resolved", "awaiting_member"]),
          lte(
            supportTickets.lastMessageAt,
            new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000),
          ),
        ),
      )
      .returning({ id: supportTickets.id });
    for (const row of rows)
      await tx.insert(supportEvents).values({
        actorId: "system:support",
        requestId: randomUUID(),
        ticketId: row.id,
        action: "auto_close",
        inputHash: "system",
        changes: { status: "closed", reason: "inactive_14_days" },
      });
    return rows.length;
  });
}
