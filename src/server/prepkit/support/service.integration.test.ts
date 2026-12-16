// @vitest-environment node
import { randomUUID } from "node:crypto";
import * as schema from "@/server/db/schema";
import { applyTestSchema } from "@/test/db-schema";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createSupportTicket,
  getSupportTicket,
  replySupportTicket,
  resolveSupportTicket,
} from "./service";
let client: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle<typeof schema>>;
const owner = randomUUID();
const other = randomUUID();
const staff = randomUUID();
const input = () => ({
  requestId: randomUUID(),
  subject: "Account access problem",
  category: "account" as const,
  body: "Please help me access my account again.",
  locale: "en" as const,
});
beforeAll(async () => {
  if (!process.env.TEST_DATABASE_URL)
    throw new Error("TEST_DATABASE_URL required");
  client = postgres(process.env.TEST_DATABASE_URL, { max: 5 });
  await applyTestSchema(client);
  db = drizzle(client, { schema });
  await db.insert(schema.users).values(
    [owner, other, staff].map((id) => ({
      id,
      email: `${id}@example.test`,
      name: "Test member",
    })),
  );
  await db
    .insert(schema.memberRoles)
    .values({ userId: staff, role: "moderator" });
}, 30000);
afterAll(async () => {
  await client?.end();
});
describe("support persistence and authorization", () => {
  it("creates once under concurrent retry, writes two delivery intents and conceals ownership", async () => {
    const request = input();
    const [a, b] = await Promise.all([
      createSupportTicket(db, owner, request),
      createSupportTicket(db, owner, request),
    ]);
    expect(a.publicId).toBe(b.publicId);
    const detail = await getSupportTicket(db, owner, a.publicId);
    expect(detail.messages).toHaveLength(1);
    expect(detail.ticket.status).toBe("awaiting_staff");
    expect(
      await client`select * from prepkit_support_deliveries where ticket_id=${a.id}`,
    ).toHaveLength(2);
    await expect(getSupportTicket(db, other, a.publicId)).rejects.toMatchObject(
      { code: "NOT_FOUND" },
    );
    await expect(
      replySupportTicket(db, other, {
        requestId: randomUUID(),
        publicId: a.publicId,
        body: "Foreign reply",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      createSupportTicket(db, owner, {
        ...request,
        subject: "Different subject",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("rechecks staff roles, resolves, replies, and prevents replies to closed tickets", async () => {
    const ticket = await createSupportTicket(db, other, input());
    await expect(
      replySupportTicket(
        db,
        owner,
        {
          requestId: randomUUID(),
          publicId: ticket.publicId,
          body: "Fake staff",
        },
        true,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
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
    expect(
      (await getSupportTicket(db, other, ticket.publicId)).ticket.status,
    ).toBe("awaiting_member");
    await resolveSupportTicket(db, other, {
      requestId: randomUUID(),
      publicId: ticket.publicId,
    });
    await replySupportTicket(db, other, {
      requestId: randomUUID(),
      publicId: ticket.publicId,
      body: "Still need help.",
    });
    await db
      .update(schema.supportTickets)
      .set({ status: "closed" })
      .where(eq(schema.supportTickets.publicId, ticket.publicId));
    await expect(
      replySupportTicket(db, other, {
        requestId: randomUUID(),
        publicId: ticket.publicId,
        body: "More",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("enforces five accepted creates per hour without counting retries", async () => {
    const member = randomUUID();
    await db.insert(schema.users).values({
      id: member,
      email: `${member}@example.test`,
      name: "Limit test",
    });
    const request = input();
    await createSupportTicket(db, member, request);
    await createSupportTicket(db, member, request);
    for (let i = 0; i < 4; i++) await createSupportTicket(db, member, input());
    await expect(
      createSupportTicket(db, member, input()),
    ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
  });
});
