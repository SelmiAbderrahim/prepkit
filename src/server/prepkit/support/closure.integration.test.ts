import * as schema from "@/server/db/schema";
import { applyTestSchema } from "@/test/db-schema";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, expect, it } from "vitest";
import { closeInactiveSupportTickets } from "./closure";
let client: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle<typeof schema>>;
beforeAll(async () => {
  client = postgres(process.env.TEST_DATABASE_URL ?? "", { max: 5 });
  await applyTestSchema(client);
  db = drizzle(client, { schema });
}, 30000);
afterAll(async () => {
  await client?.end();
});
it("closes only eligible inactive tickets, once, with immutable evidence", async () => {
  const now = new Date("2026-10-02T12:00:00Z");
  const old = new Date("2026-09-18T12:00:00Z");
  await db.insert(schema.supportTickets).values([
    {
      publicId: "PK-000001",
      userEmail: "one@example.test",
      subject: "Resolved old",
      category: "other",
      status: "resolved",
      lastMessageAt: old,
    },
    {
      publicId: "PK-000002",
      userEmail: "two@example.test",
      subject: "Staff needed",
      category: "other",
      status: "awaiting_staff",
      lastMessageAt: old,
    },
    {
      publicId: "PK-000003",
      userEmail: "three@example.test",
      subject: "Recently replied",
      category: "other",
      status: "awaiting_member",
      lastMessageAt: new Date(old.getTime() + 1),
    },
  ]);
  expect(await closeInactiveSupportTickets(db, now)).toBe(1);
  const rows =
    await client`select public_id,status from prepkit_support_tickets order by public_id`;
  expect(rows.map((x) => x.status)).toEqual([
    "closed",
    "awaiting_staff",
    "awaiting_member",
  ]);
  expect(await closeInactiveSupportTickets(db, now)).toBe(0);
  expect(
    await client`select * from prepkit_support_events where action='auto_close'`,
  ).toHaveLength(1);
});
