// @vitest-environment node
import { execFileSync } from "node:child_process";

import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  checkPrepkitRateLimit: vi.fn(),
}));

vi.mock("@/server/prepkit/rate-limits", () => ({
  checkPrepkitRateLimit: mocks.checkPrepkitRateLimit,
}));

import { type ErrorKey, translateError } from "@/lib/i18n/errors";
import * as schema from "@/server/db/schema";
import type { Context } from "@/server/trpc/context";
import { legalReportsRouter } from "@/server/trpc/routers/legal-reports";
import { applyTestSchema } from "@/test/db-schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const USER_ID = "44000000-0000-4000-8000-000000000101";
const LISTING_ID = "44000000-0000-4000-8000-000000000102";
const REQUEST_ID = "p44-database-legal-report";

let sql: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle<typeof schema>>;

function context(): Context {
  return {
    db: db as Context["db"],
    session: {
      user: { id: USER_ID },
      session: { expiresAt: new Date("2099-01-01T00:00:00Z") },
    } as Context["session"],
    locale: "en",
    ip: "198.51.100.144",
    t: (key: ErrorKey) => translateError(key, "en"),
  };
}

beforeAll(async () => {
  if (!databaseUrl)
    throw new Error(
      "TEST_DATABASE_URL is required for PrepKit legal integration tests",
    );
  sql = postgres(databaseUrl, { max: 4, prepare: false });
  await applyTestSchema(sql);
  execFileSync(process.execPath, ["scripts/seed-prepkit-registries.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
  db = drizzle(sql, { schema });
  await sql`delete from users where id=${USER_ID}`;
  await sql`delete from prepkit_listings where id=${LISTING_ID}`;
  await sql`
    insert into users (id,email,email_verified,role)
    values (${USER_ID},'p44-legal-member@example.invalid',true,'user')
  `;
  await db.insert(schema.listings).values({
    id: LISTING_ID,
    slug: "p44-legal-listing",
    title: "Prompt 44 synthetic legal listing",
    description: "Original deterministic fixture for correction intake.",
    url: "https://example.invalid/p44-legal-listing",
    type: "resource",
    difficulty: "medium",
    priceModel: "free",
    contentMode: "original",
    sourceRepo: "tech-interview-handbook",
    license: "mit",
    status: "pending",
    attribution: {
      sourceUrl: "https://example.invalid/p44-source",
      party: "Synthetic fixture publisher",
      notice: "Synthetic test notice.",
      licenseSnapshotHash: null,
      acquisitionMethod: "manual",
      contentHash: null,
      modificationNote: "Created for deterministic testing.",
      section: "directory",
    },
  });
  await db
    .update(schema.listings)
    .set({ status: "approved" })
    .where(eq(schema.listings.id, LISTING_ID));
  mocks.checkPrepkitRateLimit.mockResolvedValue({
    ok: true,
    remaining: 4,
    retryAfterMs: 0,
  });
}, 60_000);

afterAll(async () => {
  if (!sql) return;
  await sql`delete from users where id=${USER_ID}`;
  await sql`delete from prepkit_listings where id=${LISTING_ID}`;
  await sql.end({ timeout: 5 });
});

describe.sequential("legal correction PostgreSQL workflow", () => {
  it("queues one idempotent takedown report with one immutable audit event", async () => {
    const caller = legalReportsRouter.createCaller(context());
    const input = {
      targetType: "listing" as const,
      targetId: LISTING_ID,
      reason: "attribution" as const,
      details: "Synthetic attribution correction for moderator review.",
      locale: "en" as const,
      requestId: REQUEST_ID,
    };
    const first = await caller.create(input);
    await expect(caller.create(input)).resolves.toEqual(first);

    const reports = await db
      .select()
      .from(schema.itemReports)
      .where(
        and(
          eq(schema.itemReports.userId, USER_ID),
          eq(schema.itemReports.requestId, REQUEST_ID),
        ),
      );
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      id: first.id,
      targetType: "listing",
      targetId: LISTING_ID,
      reason: "attribution",
      status: "open",
    });

    const audit = await db
      .select()
      .from(schema.editorialAuditEvents)
      .where(
        and(
          eq(schema.editorialAuditEvents.aggregate, "item_report"),
          eq(schema.editorialAuditEvents.entityId, first.id),
        ),
      );
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actorUserId: USER_ID,
      action: "legal_report_received",
      reason: "attribution",
      idempotencyKey: `legal-report:${first.id}`,
    });
    expect(audit[0]?.requestHash).toMatch(/^[a-f0-9]{64}$/);
  });
});
