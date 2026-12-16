import "server-only";
import { env } from "@/lib/env";
import {
  type SupportSender,
  deliverSupportEmails,
} from "@/server/email/support";
import { closeInactiveSupportTickets } from "./closure";
import { processSupportInbound } from "./inbound";
import type { SupportDatabase } from "./service";
export async function runSupportMaintenance(
  db: SupportDatabase,
  options: {
    now?: Date;
    limit?: number;
    sender?: SupportSender;
    getEmail?: (id: string) => Promise<unknown>;
  } = {},
) {
  const now = options.now ?? new Date();
  const inbound =
    env.SUPPORT_INBOUND_ENABLED === "true"
      ? await processSupportInbound(db, { ...options, now })
      : { processed: 0, failed: 0 };
  const delivery = await deliverSupportEmails(db, { ...options, now });
  const closed = await closeInactiveSupportTickets(db, now);
  return {
    closed,
    sent: delivery.sent,
    failed: delivery.failed,
    inboundProcessed: inbound.processed,
    inboundFailed: inbound.failed,
  };
}
