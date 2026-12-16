// @vitest-environment node
import { randomUUID } from "node:crypto";
import * as schema from "@/server/db/schema";
import { applyTestSchema } from "@/test/db-schema";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  acceptSupportWebhook,
  appendSupportInbound,
  processSupportInbound,
} from "./inbound";
import {
  createSupportTicket,
  getSupportTicket,
  replySupportTicket,
  supportActorUsage,
} from "./service";
vi.mock("@/lib/env", () => ({
  env: {
    SUPPORT_INBOX_EMAIL: "support@example.test",
    SUPPORT_FROM_EMAIL: "Support <support@example.test>",
    NEXT_PUBLIC_APP_URL: "https://example.test",
  },
}));
let client: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle<typeof schema>>;
const owner = randomUUID();
beforeAll(async () => {
  client = postgres(process.env.TEST_DATABASE_URL ?? "", { max: 5 });
  await applyTestSchema(client);
  db = drizzle(client, { schema });
  await db
    .insert(schema.users)
    .values({ id: owner, email: "member@example.test", name: "Member" });
}, 30000);
afterAll(async () => {
  await client?.end();
});
const email = (subject: string) => ({
  id: randomUUID(),
  message_id: `<${randomUUID()}@mail.test>`,
  from: "Member <member@example.test>",
  to: ["support@example.test"],
  subject,
  text: "Here is the reply.\n\nOn Monday someone wrote:\n> old",
  html: null,
  headers: {},
  authentication: { spf: "pass", dkim: "pass", dmarc: "pass" },
});
describe("support inbound persistence", () => {
  it("appends authenticated member replies once under concurrent replay", async () => {
    const ticket = await createSupportTicket(db, owner, {
      requestId: randomUUID(),
      subject: "Account help",
      body: "Please help with my account access.",
      category: "account",
      locale: "en",
    });
    const received = email(`Re: [${ticket.publicId}] Account help`);
    await Promise.all([
      appendSupportInbound(db, received),
      appendSupportInbound(db, received),
    ]);
    const thread = await getSupportTicket(db, owner, ticket.publicId);
    expect(thread.messages).toHaveLength(2);
    expect(thread.messages[1]).toMatchObject({
      body: "Here is the reply.",
      source: "email",
      authorType: "member",
      emailMessageId: received.message_id,
    });
    expect(thread.ticket.status).toBe("awaiting_staff");
  });
  it("quarantines spoofed headers and unrelated senders without modifying the referenced ticket", async () => {
    const ticket = await createSupportTicket(db, owner, {
      requestId: randomUUID(),
      subject: "Account help",
      body: "Please help with my account question.",
      category: "account",
      locale: "en",
    });
    const received = email(`[${ticket.publicId}] Account help`);
    const unauthenticated = {
      ...received,
      authentication: undefined,
      headers: { "Authentication-Results": "attacker; dmarc=pass" },
    };
    const triage = await appendSupportInbound(db, unauthenticated);
    const [triageRow] =
      await client`select user_id from prepkit_support_tickets where public_id=${"publicId" in triage ? triage.publicId : "missing"}`;
    expect(triageRow?.user_id).toBeNull();
    expect(
      (await getSupportTicket(db, owner, ticket.publicId)).messages,
    ).toHaveLength(1);
  });
  it("ignores automatic messages and our own outbound mail", async () => {
    expect(
      await appendSupportInbound(db, {
        ...email("Help"),
        headers: { "Auto-Submitted": "auto-replied" },
      }),
    ).toEqual({ ignored: true });
    expect(
      await appendSupportInbound(db, {
        ...email("Help"),
        from: "support@example.test",
      }),
    ).toEqual({ ignored: true });
  });
});

it("persists webhook receipts before processing and retries provider outages", async () => {
  const ticket = await createSupportTicket(db, owner, {
    requestId: randomUUID(),
    subject: "Follow-up help",
    body: "Please help with this support request.",
    category: "other",
    locale: "en",
  });
  const received = email(`Re: [${ticket.publicId}] Follow-up help`);
  const eventId = randomUUID();
  const now = new Date(Date.now() + 1000);
  await acceptSupportWebhook(db, eventId, received.id);
  await acceptSupportWebhook(db, eventId, received.id);
  expect(
    await client`select * from prepkit_support_receipts where id=${eventId}`,
  ).toHaveLength(1);
  expect(
    await processSupportInbound(db, {
      now,
      getEmail: async () => {
        throw new Error("provider unavailable");
      },
    }),
  ).toEqual({ processed: 0, failed: 1 });
  expect(
    await processSupportInbound(db, {
      now: new Date(now.getTime() + 301000),
      getEmail: async () => received,
    }),
  ).toEqual({ processed: 1, failed: 0 });
  expect(
    (await getSupportTicket(db, owner, ticket.publicId)).messages,
  ).toHaveLength(2);
  expect(
    await processSupportInbound(db, {
      now: new Date(now.getTime() + 601000),
      getEmail: async () => received,
    }),
  ).toEqual({ processed: 0, failed: 0 });
});

it("counts known-member email creates together with web creates", async () => {
  const id = randomUUID();
  const address = `${id}@example.test`;
  await db.insert(schema.users).values({ id, email: address, name: "Member" });
  for (let n = 0; n < 5; n++)
    await createSupportTicket(db, id, {
      requestId: randomUUID(),
      subject: "Limit help",
      body: "Please help with this support issue.",
      category: "other",
      locale: "en",
    });
  expect(
    await appendSupportInbound(db, {
      ...email("Sixth request"),
      from: address,
    }),
  ).toEqual({ ignored: true });
});

it("matches reply headers and links replacement requests for authorized closed threads", async () => {
  const id = randomUUID();
  const address = `${id}@example.test`;
  await db.insert(schema.users).values({ id, email: address, name: "Member" });
  const ticket = await createSupportTicket(db, id, {
    requestId: randomUUID(),
    subject: "Thread help",
    body: "Please help with this support issue.",
    category: "other",
    locale: "en",
  });
  const first = (await getSupportTicket(db, id, ticket.publicId)).messages[0];
  const received = {
    ...email("Changed email subject"),
    from: address,
    headers: {
      "In-Reply-To": first?.emailMessageId ?? "",
      References: "<unrelated@mail.test>",
    },
  };
  expect(await appendSupportInbound(db, received)).toEqual({
    ignored: false,
    publicId: ticket.publicId,
  });
  await client`update prepkit_support_tickets set status='closed' where id=${ticket.id}`;
  const result = await appendSupportInbound(db, {
    ...received,
    message_id: `<${randomUUID()}@mail.test>`,
    subject: `Re: [${ticket.publicId}] Thread help`,
  });
  expect(result).toMatchObject({ ignored: false });
  if (!("publicId" in result)) throw new Error("Expected linked request");
  expect(result.publicId).not.toBe(ticket.publicId);
  const [event] =
    await client`select e.changes from prepkit_support_events e join prepkit_support_tickets t on t.id=e.ticket_id where t.public_id=${result.publicId}`;
  expect(event?.changes.linkedTicketId).toBe(ticket.id);
  expect(
    (await getSupportTicket(db, id, ticket.publicId)).messages,
  ).toHaveLength(2);
});

it("attributes staff email replies to staff and preserves the member allowance", async () => {
  const memberId = randomUUID();
  const staffId = randomUUID();
  const address = `${staffId}@example.test`;
  await db.insert(schema.users).values([
    { id: memberId, email: `${memberId}@example.test`, name: "Member" },
    { id: staffId, email: address, name: "Staff" },
  ]);
  await db
    .insert(schema.memberRoles)
    .values({ userId: staffId, role: "moderator" });
  const ticket = await createSupportTicket(db, memberId, {
    requestId: randomUUID(),
    subject: "Staff budget help",
    body: "Please help with this support issue.",
    category: "other",
    locale: "en",
  });
  const received = {
    ...email(`Re: [${ticket.publicId}] Staff budget help`),
    from: address,
  };
  expect(await appendSupportInbound(db, received)).toMatchObject({
    ignored: false,
  });
  expect(
    await db.transaction((tx) => supportActorUsage(tx, staffId, "reply")),
  ).toBe(1);
  expect(
    await db.transaction((tx) => supportActorUsage(tx, memberId, "reply")),
  ).toBe(0);
  await db.insert(schema.supportEvents).values(
    Array.from({ length: 29 }, () => ({
      actorId: staffId,
      requestId: randomUUID(),
      ticketId: ticket.id,
      action: "reply",
      inputHash: "test",
      changes: {},
    })),
  );
  expect(
    await appendSupportInbound(db, {
      ...received,
      message_id: `<${randomUUID()}@mail.test>`,
    }),
  ).toEqual({ ignored: true });
  await expect(
    replySupportTicket(db, memberId, {
      requestId: randomUUID(),
      publicId: ticket.publicId,
      body: "Thank you for helping with this.",
    }),
  ).resolves.toMatchObject({ status: "awaiting_staff" });
});
