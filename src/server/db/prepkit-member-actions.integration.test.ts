// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import * as schema from "@/server/db/schema";
import {
  MemberActionError,
  createItemReport,
  favoriteState,
  setUpvote,
  upvoteState,
} from "@/server/prepkit/member-actions";
import { applyTestSchema } from "@/test/db-schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const USER_A = "34000000-0000-4000-8000-000000000101";
const USER_B = "34000000-0000-4000-8000-000000000102";
const LISTING = "34000000-0000-4000-8000-000000000110";
const PENDING = "34000000-0000-4000-8000-000000000111";

let sql: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle<typeof schema>>;

beforeAll(async () => {
  if (!databaseUrl)
    throw new Error(
      "TEST_DATABASE_URL is required for PrepKit member-action integration tests",
    );
  sql = postgres(databaseUrl, { max: 8, prepare: false });
  await applyTestSchema(sql);
  execFileSync(process.execPath, ["scripts/seed-prepkit-registries.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
  db = drizzle(sql, { schema });
  await sql`
    insert into users (id, email, email_verified, role) values
      (${USER_A}, 'p34-member-a@example.invalid', true, 'user'),
      (${USER_B}, 'p34-member-b@example.invalid', true, 'user')
    on conflict (id) do nothing
  `;
  const base = {
    slug: "p34-member-action-base",
    title: "Prompt 34 synthetic listing",
    description: "Original deterministic fixture without licensed content.",
    url: "https://example.invalid/p34-listing",
    type: "resource",
    difficulty: "medium",
    priceModel: "free",
    contentMode: "original",
    sourceRepo: "tech-interview-handbook",
    license: "mit",
    attribution: {
      sourceUrl: "https://example.invalid/source",
      party: "Synthetic Fixture Publisher",
      notice: "Synthetic test notice.",
      licenseSnapshotHash: null,
      acquisitionMethod: "manual",
      contentHash: null,
      modificationNote: "Created for deterministic testing.",
      section: "directory",
    },
  } satisfies typeof schema.listings.$inferInsert;
  await db
    .insert(schema.listings)
    .values([
      { ...base, id: LISTING, slug: "p34-member-action", status: "pending" },
      { ...base, id: PENDING, slug: "p34-member-pending", status: "pending" },
    ])
    .onConflictDoNothing();
  await db
    .update(schema.listings)
    .set({ status: "approved" })
    .where(eq(schema.listings.id, LISTING));
}, 30_000);

afterAll(async () => {
  if (sql) {
    await sql`delete from prepkit_listings where id in (${LISTING}, ${PENDING})`;
    await sql`delete from users where id in (${USER_A}, ${USER_B})`;
    await sql.end({ timeout: 5 });
  }
});

describe.sequential("prompt 33 member actions database contract", () => {
  it("records migration constraints and indexes", async () => {
    const migration = readFileSync(
      "drizzle/0020_prepkit_member_actions.sql",
      "utf8",
    );
    for (const fragment of [
      "prepkit_item_reports_target_type_check",
      "prepkit_item_reports_reason_check",
      "prepkit_item_reports_status_check",
      "prepkit_item_reports_text_check",
      "prepkit_item_reports_request_idx",
      "ON DELETE cascade",
    ])
      expect(migration).toContain(fragment);
  });

  it("keeps favorite reads scoped to one member", async () => {
    await db.insert(schema.favorites).values({
      userId: USER_A,
      targetType: "listing",
      targetId: LISTING,
    });
    await expect(
      favoriteState(db, USER_A, { targetType: "listing", targetId: LISTING }),
    ).resolves.toEqual({ favorite: true });
    await expect(
      favoriteState(db, USER_B, { targetType: "listing", targetId: LISTING }),
    ).resolves.toEqual({ favorite: false });
  });

  it("makes desired-state upvotes idempotent and never drops the counter below zero", async () => {
    await expect(upvoteState(db, USER_A, LISTING)).resolves.toEqual({
      upvoted: false,
      upvotes: 0,
    });
    await expect(
      setUpvote(db, USER_A, { listingId: LISTING, upvoted: true }),
    ).resolves.toEqual({ upvoted: true, upvotes: 1 });
    await expect(
      setUpvote(db, USER_A, { listingId: LISTING, upvoted: true }),
    ).resolves.toEqual({ upvoted: true, upvotes: 1 });
    await db
      .update(schema.listings)
      .set({ upvotes: 0 })
      .where(eq(schema.listings.id, LISTING));
    await expect(
      setUpvote(db, USER_A, { listingId: LISTING, upvoted: false }),
    ).resolves.toEqual({ upvoted: false, upvotes: 0 });
    await expect(
      setUpvote(db, USER_A, { listingId: LISTING, upvoted: false }),
    ).resolves.toEqual({ upvoted: false, upvotes: 0 });
    await expect(upvoteState(db, USER_A, PENDING)).rejects.toEqual(
      new MemberActionError("NOT_FOUND"),
    );
  });

  it("replays the same report and rejects a reused request id with different content", async () => {
    const input = {
      targetType: "listing" as const,
      targetId: LISTING,
      reason: "incorrect" as const,
      details: "Synthetic correction evidence.",
      locale: "en" as const,
      requestId: "p34-report-request-1",
    };
    const first = await createItemReport(db, USER_A, input);
    await expect(createItemReport(db, USER_A, input)).resolves.toEqual(first);
    await expect(
      createItemReport(db, USER_A, {
        ...input,
        details: "Different evidence.",
      }),
    ).rejects.toEqual(new MemberActionError("CONFLICT"));
    await expect(
      createItemReport(db, USER_B, { ...input, targetId: PENDING }),
    ).rejects.toEqual(new MemberActionError("NOT_FOUND"));
  });

  it("enforces report checks, per-member uniqueness, and user cascades", async () => {
    await expect(
      sql`insert into prepkit_item_reports
          (user_id,target_type,target_id,reason,details,locale,status,request_id)
          values (${USER_A},'bad',${LISTING},'incorrect','x','en','open','p34-invalid-target')`,
    ).rejects.toThrow();
    await expect(
      sql`insert into prepkit_item_reports
          (user_id,target_type,target_id,reason,details,locale,status,request_id)
          values (${USER_A},'listing',${LISTING},'bad','x','en','open','p34-invalid-reason')`,
    ).rejects.toThrow();
    await expect(
      sql`insert into prepkit_item_reports
          (user_id,target_type,target_id,reason,details,locale,status,request_id)
          values (${USER_A},'listing',${LISTING},'incorrect',' ','en','open','p34-invalid-text')`,
    ).rejects.toThrow();
    await expect(
      sql`insert into prepkit_item_reports
          (user_id,target_type,target_id,reason,details,locale,status,request_id)
          values (${USER_A},'listing',${LISTING},'incorrect','x','en','bad','p34-invalid-status')`,
    ).rejects.toThrow();
    await expect(
      sql`insert into prepkit_item_reports
          (user_id,target_type,target_id,reason,details,locale,status,request_id)
          values (${USER_A},'listing',${LISTING},'incorrect','duplicate','en','open','p34-report-request-1')`,
    ).rejects.toThrow();

    await sql`delete from users where id=${USER_B}`;
    const rows = await sql`
      select count(*)::int as count from prepkit_item_reports where user_id=${USER_B}
    `;
    expect(rows).toEqual([{ count: 0 }]);
  });
});
