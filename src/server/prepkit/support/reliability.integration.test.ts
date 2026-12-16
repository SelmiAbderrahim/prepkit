// @vitest-environment node
import { randomUUID } from "node:crypto";
import * as schema from "@/server/db/schema";
import {
  type SupportEmailEnvelope,
  deliverSupportEmails,
} from "@/server/email/support";
import { applyTestSchema } from "@/test/db-schema";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createSupportTicket, replySupportTicket } from "./service";
vi.mock("@/lib/env", () => ({
  env: {
    NEXT_PUBLIC_APP_URL: "https://example.test",
    APP_URL: "https://example.test",
    SUPPORT_FROM_EMAIL: "Support <support@example.test>",
    SUPPORT_INBOX_EMAIL: "support@example.test",
  },
}));
let client: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle<typeof schema>>;
const owner = randomUUID();
beforeAll(async () => {
  if (!process.env.TEST_DATABASE_URL)
    throw new Error("TEST_DATABASE_URL required");
  client = postgres(process.env.TEST_DATABASE_URL, { max: 5 });
  await applyTestSchema(client);
  db = drizzle(client, { schema });
  await db
    .insert(schema.users)
    .values({ id: owner, email: "member@example.test", name: "Member" });
}, 30000);
afterAll(async () => {
  await client?.end();
});
async function create() {
  return createSupportTicket(db, owner, {
    requestId: randomUUID(),
    subject: "Help with account",
    category: "account",
    body: "Please help me with this account issue.",
    locale: "en",
  });
}
describe("support durable delivery", () => {
  it("delivers separate confirmation and inbox envelopes exactly once", async () => {
    const ticket = await create();
    const calls: { email: SupportEmailEnvelope; key: string }[] = [];
    const sender = async (email: SupportEmailEnvelope, key: string) => {
      calls.push({ email, key });
      return randomUUID();
    };
    expect(
      await deliverSupportEmails(db, { ticketId: ticket.id, sender }),
    ).toEqual({ sent: 2, failed: 0 });
    expect(new Set(calls.map((x) => x.key)).size).toBe(2);
    expect(new Set(calls.map((x) => x.email.headers["Message-ID"])).size).toBe(
      2,
    );
    expect(
      calls.find((x) => x.email.to === "member@example.test")?.email.replyTo,
    ).toBe("support@example.test");
    expect(
      calls.find((x) => x.email.to === "support@example.test")?.email.replyTo,
    ).toBe("member@example.test");
    expect(
      await deliverSupportEmails(db, { ticketId: ticket.id, sender }),
    ).toEqual({ sent: 0, failed: 0 });
  });
  it("retains failed delivery and retries with the same provider idempotency key", async () => {
    const ticket = await create();
    const keys: string[] = [];
    let fail = true;
    const now = new Date();
    const sender = async (_email: SupportEmailEnvelope, key: string) => {
      keys.push(key);
      if (fail) throw new Error("provider down");
      return randomUUID();
    };
    expect(
      await deliverSupportEmails(db, { ticketId: ticket.id, sender, now }),
    ).toEqual({ sent: 0, failed: 2 });
    expect(
      await db
        .select()
        .from(schema.supportTickets)
        .where(eq(schema.supportTickets.id, ticket.id)),
    ).toHaveLength(1);
    fail = false;
    expect(
      await deliverSupportEmails(db, {
        ticketId: ticket.id,
        sender,
        now: new Date(now.getTime() + 3600000),
      }),
    ).toEqual({ sent: 2, failed: 0 });
    expect(keys.slice(0, 2).sort()).toEqual(keys.slice(2).sort());
  });
  it("threads staff replies using the member confirmation RFC ID", async () => {
    const ticket = await create();
    const emails: SupportEmailEnvelope[] = [];
    const sender = async (email: SupportEmailEnvelope) => {
      emails.push(email);
      return randomUUID();
    };
    await deliverSupportEmails(db, { ticketId: ticket.id, sender });
    const confirmationId = emails.find((x) => x.to === "member@example.test")
      ?.headers["Message-ID"];
    const staff = randomUUID();
    await db
      .insert(schema.users)
      .values({ id: staff, email: "staff@example.test", name: "Staff" });
    await db
      .insert(schema.memberRoles)
      .values({ userId: staff, role: "moderator" });
    await replySupportTicket(
      db,
      staff,
      {
        requestId: randomUUID(),
        publicId: ticket.publicId,
        body: "We can help.",
      },
      true,
    );
    await deliverSupportEmails(db, { ticketId: ticket.id, sender });
    expect(emails[2]?.headers.References).toContain(confirmationId);
  });
  it("quarantines uncertain attempts after the provider idempotency window", async () => {
    const ticket = await create();
    const before = new Date(Date.now() - 25 * 3600000);
    await db
      .update(schema.supportDeliveries)
      .set({ firstAttemptAt: before, attempts: 1 })
      .where(eq(schema.supportDeliveries.ticketId, ticket.id));
    const sender = vi.fn(async () => randomUUID());
    expect(
      await deliverSupportEmails(db, { ticketId: ticket.id, sender }),
    ).toEqual({ sent: 0, failed: 2 });
    expect(sender).not.toHaveBeenCalled();
    const rows = await db
      .select()
      .from(schema.supportDeliveries)
      .where(eq(schema.supportDeliveries.ticketId, ticket.id));
    expect(rows.every((x) => x.state === "failed")).toBe(true);
  });
});

it("does not quarantine unsent deliveries waiting for configuration", async () => {
  const ticket = await create();
  const now = new Date(Date.now() + 1000);
  expect(await deliverSupportEmails(db, { ticketId: ticket.id, now })).toEqual({
    sent: 0,
    failed: 2,
  });
  const rows = await db
    .select()
    .from(schema.supportDeliveries)
    .where(eq(schema.supportDeliveries.ticketId, ticket.id));
  expect(rows.every((row) => row.firstAttemptAt === null)).toBe(true);
  expect(
    await deliverSupportEmails(db, {
      ticketId: ticket.id,
      now: new Date(now.getTime() + 25 * 3600000),
      sender: async () => randomUUID(),
    }),
  ).toEqual({ sent: 2, failed: 0 });
});
