// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import * as schema from "@/server/db/schema";
import {
  AccountError,
  deleteAccount,
  exportAccountData,
  listSavedItems,
  progressSummaries,
  readAccountPreferences,
  readAccountProfile,
  recentInterviews,
  savedTotals,
  updateAccountLocale,
  updateAccountPreferences,
  updateAccountProfile,
} from "@/server/prepkit/account";
import { applyTestSchema } from "@/test/db-schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const USER = "38000000-0000-4000-8000-000000000101";
const OTHER = "38000000-0000-4000-8000-000000000102";
const LISTING = "38000000-0000-4000-8000-000000000110";
const ROADMAP = "38000000-0000-4000-8000-000000000120";
const NODE = "38000000-0000-4000-8000-000000000121";
const INTRO = "38000000-0000-4000-8000-000000000122";
const SESSION = "38000000-0000-4000-8000-000000000130";
const SESSION_WITHOUT_REPORT = "38000000-0000-4000-8000-000000000132";
const ATTEMPT = "38000000-0000-4000-8000-000000000133";
const COMPANY = "38000000-0000-4000-8000-000000000191";
const QUESTION = "38000000-0000-4000-8000-000000000192";

let sql: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle<typeof schema>>;

beforeAll(async () => {
  if (!databaseUrl)
    throw new Error(
      "TEST_DATABASE_URL is required for prompt 38 account integration tests",
    );
  sql = postgres(databaseUrl, { max: 8, prepare: false });
  await applyTestSchema(sql);
  execFileSync(process.execPath, ["scripts/seed-prepkit-registries.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
  db = drizzle(sql, { schema });
  await sql`insert into prepkit_question_patterns (id,slug,name_key,sort_order,published_at)
    values ('p38-pattern','p38-pattern','prepkit.questionPatterns.p38',380,now())`;
  await sql`insert into users (id,email,email_verified,name) values
    (${USER},'p38-member@example.invalid',true,'Original'),
    (${OTHER},'p38-other@example.invalid',true,'Other')`;
  await db.insert(schema.listings).values({
    id: LISTING,
    slug: "p38-account-listing",
    title: "Prompt 38 synthetic listing",
    description: "Original deterministic fixture.",
    url: "https://example.invalid/p38",
    type: "resource",
    difficulty: "medium",
    priceModel: "free",
    contentMode: "original",
    sourceRepo: "tech-interview-handbook",
    license: "mit",
    upvotes: 1,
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
  });
  await db
    .update(schema.listings)
    .set({ status: "approved" })
    .where(eq(schema.listings.id, LISTING));
  await db.insert(schema.roadmaps).values({
    id: ROADMAP,
    slug: "p38-account-roadmap",
    title: "Prompt 38 roadmap",
    description: "Original deterministic roadmap fixture.",
    roleId: "software-engineer",
    origin: "original",
  });
  // Prompt 64 P0-3: the root is the roadmap's introduction; the one
  // trackable step sits under it.
  await db.insert(schema.roadmapNodes).values({
    id: INTRO,
    roadmapId: ROADMAP,
    title: "Prompt 38 roadmap",
    position: 0,
    directAnswer: "Introduction to the deterministic roadmap.",
  });
  await db.insert(schema.roadmapNodes).values({
    id: NODE,
    roadmapId: ROADMAP,
    parentId: INTRO,
    title: "First step",
    position: 1,
    directAnswer: "Practice one deterministic concept.",
  });
  await db
    .update(schema.roadmaps)
    .set({ status: "approved" })
    .where(eq(schema.roadmaps.id, ROADMAP));
}, 30_000);

afterAll(async () => {
  if (sql) await sql.end({ timeout: 5 });
});

describe.sequential("prompt 37 account database and privacy contract", () => {
  it("records migration constraints and append-only audit protection", async () => {
    const migration = readFileSync(
      "drizzle/0021_prepkit_member_account.sql",
      "utf8",
    );
    expect(migration).toContain("prepkit_member_preferences_consent_check");
    expect(migration).toContain("prepkit_account_audit_events");
    expect(migration).toMatch(/reject.*(update|delete)/is);
  });

  it("defaults preferences, preserves explicit consent, and audits changed fields", async () => {
    await expect(readAccountPreferences(db, USER)).resolves.toMatchObject({
      locale: null,
      newsletterOptIn: false,
      newsletterConsentAt: null,
      submissionEmails: true,
    });
    await updateAccountProfile(db, USER, {
      name: "  Updated  ",
      requestId: "p38-profile-1",
    });
    await expect(
      updateAccountProfile(db, OTHER, {
        name: "   ",
        requestId: "p38-profile-empty",
      }),
    ).resolves.toEqual({ name: "" });
    await expect(
      updateAccountProfile(db, "38000000-0000-4000-8000-000000000199", {
        name: "Missing",
        requestId: "p38-profile-missing",
      }),
    ).rejects.toEqual(new AccountError("NOT_FOUND", "notFound"));
    const opted = await updateAccountPreferences(db, USER, {
      locale: "ar",
      newsletterOptIn: true,
      submissionEmails: false,
      requestId: "p38-pref-1",
    });
    const preserved = await updateAccountPreferences(db, USER, {
      locale: "ar",
      newsletterOptIn: true,
      submissionEmails: false,
      requestId: "p38-pref-2",
    });
    expect(preserved.newsletterConsentAt).toBe(opted.newsletterConsentAt);
    const withdrawn = await updateAccountPreferences(db, USER, {
      locale: null,
      newsletterOptIn: false,
      submissionEmails: true,
      requestId: "p38-pref-3",
    });
    expect(withdrawn.newsletterConsentAt).toBeNull();
    await expect(readAccountProfile(db, USER)).resolves.toMatchObject({
      name: "Updated",
      email: "p38-member@example.invalid",
    });
    await expect(
      readAccountProfile(db, "38000000-0000-4000-8000-000000000199"),
    ).rejects.toEqual(new AccountError("NOT_FOUND", "notFound"));
    const audit = await db
      .select()
      .from(schema.accountAuditEvents)
      .where(eq(schema.accountAuditEvents.userId, USER));
    expect(audit.map((row) => row.eventType)).toEqual([
      "profile_updated",
      "preferences_updated",
      "preferences_updated",
      "preferences_updated",
    ]);
    expect(audit[1]?.payload).toEqual({
      fields: ["locale", "newsletterOptIn", "submissionEmails"],
    });
    expect(audit[2]?.payload).toEqual({ fields: [] });
  });

  it("changes only the locale and stays idempotent (P1-1)", async () => {
    await updateAccountPreferences(db, USER, {
      locale: null,
      newsletterOptIn: true,
      submissionEmails: false,
      requestId: "p62-locale-base",
    });
    const french = await updateAccountLocale(db, USER, {
      locale: "fr",
      requestId: "p62-locale-fr",
    });
    expect(french).toMatchObject({
      locale: "fr",
      newsletterOptIn: true,
      submissionEmails: false,
    });
    // A retry with the same request id writes the same row and one event.
    await updateAccountLocale(db, USER, {
      locale: "fr",
      requestId: "p62-locale-fr",
    });
    await expect(readAccountProfile(db, USER)).resolves.toMatchObject({
      preferences: {
        locale: "fr",
        newsletterOptIn: true,
        submissionEmails: false,
      },
    });
    const cleared = await updateAccountLocale(db, USER, {
      locale: null,
      requestId: "p62-locale-clear",
    });
    expect(cleared.locale).toBeNull();
    expect(cleared.newsletterOptIn).toBe(true);
    const events = await db
      .select()
      .from(schema.accountAuditEvents)
      .where(eq(schema.accountAuditEvents.userId, USER));
    expect(
      events.filter((row) => row.requestId === "p62-locale-fr"),
    ).toHaveLength(1);
  });

  it("keeps saved/progress/interview reads scoped and shapes unavailable records", async () => {
    await db.insert(schema.companies).values({
      id: COMPANY,
      slug: "p38-company",
      name: "Prompt 38 company",
      allowsAI: "unknown",
      aiPolicyNotes: "Synthetic policy evidence is unavailable.",
      policySourceUrl: "https://example.invalid/p38-policy",
      sourcePublishedAt: new Date("2026-09-20T00:00:00.000Z"),
      verifiedAt: new Date("2026-09-21T00:00:00.000Z"),
      verificationStatus: "unverified",
    });
    await db.insert(schema.questions).values({
      id: QUESTION,
      slug: "p38-question",
      title: "Prompt 38 question",
      body: "Original synthetic question.",
      topicId: "arrays",
      patternId: "p38-pattern",
      difficulty: "easy",
      externalUrl: "https://example.invalid/p38-question",
      source: "Synthetic fixture",
      license: "mit",
      sourceRepo: "tech-interview-handbook",
      sourceCommit: "3".repeat(40),
      lastSynced: new Date("2026-09-25T00:00:00.000Z"),
      attribution: {
        sourceUrl: "https://example.invalid/p38-question-source",
        party: "Synthetic Fixture Publisher",
        notice: "Synthetic test notice.",
        licenseSnapshotHash: null,
        acquisitionMethod: "manual",
        contentHash: null,
        modificationNote: "Created for deterministic testing.",
        section: "directory",
      },
    });
    await db.insert(schema.favorites).values([
      { userId: USER, targetType: "listing", targetId: LISTING },
      { userId: OTHER, targetType: "listing", targetId: LISTING },
      {
        userId: USER,
        targetType: "company",
        targetId: COMPANY,
      },
      {
        userId: USER,
        targetType: "question",
        targetId: QUESTION,
      },
      { userId: USER, targetType: "roadmap", targetId: ROADMAP },
    ]);
    await db.delete(schema.companies).where(eq(schema.companies.id, COMPANY));
    await db.delete(schema.questions).where(eq(schema.questions.id, QUESTION));
    await db.insert(schema.roadmapProgress).values([
      { userId: USER, roadmapId: ROADMAP, completedNodeIds: [NODE] },
      { userId: OTHER, roadmapId: ROADMAP, completedNodeIds: [] },
    ]);
    // Prompt 61 P3.12: a member's own roadmap addition.
    await db
      .insert(schema.memberRoadmapListings)
      .values({ userId: USER, roadmapId: ROADMAP, listingId: LISTING });
    await db.insert(schema.interviewSessions).values({
      id: SESSION,
      userId: USER,
      requestId: "38000000-0000-4000-8000-000000000131",
      requestHash: "fixture-hash",
      mode: "technical",
      persona: "neutral",
      language: "en",
      provider: "openrouter",
      model: "recorded/model",
      status: "completed",
      endedAt: new Date("2026-09-28T12:30:00.000Z"),
      startedAt: new Date("2026-09-28T12:00:00.000Z"),
    });
    await db.insert(schema.interviewReports).values({
      sessionId: SESSION,
      report: {
        correctness: { status: "assessed", score: 3, evidenceTurnIds: [] },
        communication: {
          status: "not_assessed",
          score: null,
          evidenceTurnIds: [],
        },
      } as never,
    });
    const saved = await listSavedItems(db, USER, { limit: 4, offset: 0 });
    expect(saved.hasMore).toBe(false);
    expect(saved.items).toHaveLength(4);
    expect(
      saved.items.find((row) => row.targetType === "listing"),
    ).toMatchObject({ available: true, title: "Prompt 38 synthetic listing" });
    expect(saved.items.filter((row) => !row.available)).toHaveLength(2);
    await expect(
      listSavedItems(db, USER, {
        targetType: "listing",
        limit: 1,
        offset: 0,
      }),
    ).resolves.toMatchObject({
      hasMore: false,
      items: [{ targetType: "listing" }],
    });
    await expect(savedTotals(db, USER)).resolves.toEqual({
      listing: 1,
      company: 1,
      question: 1,
      roadmap: 1,
    });
    await expect(savedTotals(db, OTHER)).resolves.toMatchObject({
      listing: 1,
      company: 0,
    });
    await expect(progressSummaries(db, USER)).resolves.toMatchObject([
      { roadmapId: ROADMAP, completed: 1, total: 1, available: true },
    ]);
    await db
      .update(schema.roadmaps)
      .set({ status: "pending" })
      .where(eq(schema.roadmaps.id, ROADMAP));
    await expect(progressSummaries(db, USER)).resolves.toMatchObject([
      { roadmapId: ROADMAP, title: null, slug: null, available: false },
    ]);
    await db
      .update(schema.roadmaps)
      .set({ status: "approved" })
      .where(eq(schema.roadmaps.id, ROADMAP));
    await expect(progressSummaries(db, OTHER)).resolves.toEqual([]);
    const interviews = await recentInterviews(db, USER, 5);
    expect(interviews[0]).toMatchObject({ id: SESSION, status: "completed" });
    expect(interviews[0]?.report?.criteria).toEqual([
      { key: "correctness", assessed: true, score: 3 },
      { key: "communication", assessed: false, score: null },
      { key: "tradeoffs", assessed: false, score: null },
      { key: "ai_fluency", assessed: false, score: null },
    ]);
    await db.insert(schema.interviewSessions).values({
      id: SESSION_WITHOUT_REPORT,
      userId: USER,
      requestId: "38000000-0000-4000-8000-000000000132",
      requestHash: "fixture-without-report",
      mode: "behavioral",
      persona: "supportive",
      language: "ar",
      provider: "openrouter",
      model: "recorded/model",
      status: "active",
      startedAt: new Date("2026-09-28T13:00:00.000Z"),
    });
    await expect(recentInterviews(db, USER, 5)).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: SESSION_WITHOUT_REPORT, report: null }),
      ]),
    );
  });

  it("exports only the owner payload, no provider key, and appends audit evidence", async () => {
    const createdAt = new Date("2026-09-28T12:10:00.000Z");
    await db.insert(schema.interviewAttempts).values({
      id: ATTEMPT,
      sessionId: SESSION,
      requestId: "38000000-0000-4000-8000-000000000134",
      content: "Synthetic answer.",
      status: "accepted",
      createdAt,
      expiresAt: new Date("2026-09-28T12:20:00.000Z"),
      acceptedAt: createdAt,
    });
    await db.insert(schema.interviewTurns).values({
      sessionId: SESSION,
      attemptId: ATTEMPT,
      sequence: 1,
      role: "user",
      content: "Synthetic answer.",
      createdAt,
    });
    await db
      .insert(schema.listingUpvotes)
      .values({ userId: USER, listingId: LISTING });
    await db.insert(schema.itemReports).values({
      userId: USER,
      targetType: "listing",
      targetId: LISTING,
      reason: "incorrect",
      details: "Synthetic report details.",
      locale: "en",
      requestId: "p38-item-report",
    });
    await db.insert(schema.submissions).values({
      submitterUserId: USER,
      statusTokenHash: "p38-status-token-hash",
      proposal: {
        title: "Synthetic member submission",
        description: "Original deterministic fixture.",
      } as never,
      normalizedUrl: "https://example.invalid/p38-submission",
      status: "draft",
      listingKind: "free_with_badge",
      locale: "en",
    });
    // Prompt 70 N-1.1: the member's support requests are part of the export.
    const [ticket] = await db
      .insert(schema.supportTickets)
      .values({
        publicId: "SUP-P70EXPORT",
        userId: USER,
        userEmail: "p70-export@example.test",
        subject: "Synthetic export request",
        category: "account",
      })
      .returning();
    await db.insert(schema.supportMessages).values({
      ticketId: ticket!.id,
      authorType: "member",
      body: "Synthetic export message body.",
      source: "web",
    });
    const data = await exportAccountData(db, USER, "p38-export-1");
    expect(data.support).toEqual([
      expect.objectContaining({
        publicId: "SUP-P70EXPORT",
        subject: "Synthetic export request",
        messages: [
          expect.objectContaining({
            authorType: "member",
            body: "Synthetic export message body.",
          }),
        ],
      }),
    ]);
    expect(data.account.id).toBe(USER);
    expect(data.favorites).toHaveLength(4);
    expect(data.roadmapProgress).toHaveLength(1);
    expect(data.roadmapAdditions).toEqual([
      expect.objectContaining({ roadmapId: ROADMAP, listingId: LISTING }),
    ]);
    expect(data.interviews).toHaveLength(2);
    expect(
      data.interviews.find((row) => row.id === SESSION)?.transcript,
    ).toEqual([
      expect.objectContaining({
        sequence: 1,
        role: "user",
        content: "Synthetic answer.",
      }),
    ]);
    expect(data.upvotes).toHaveLength(1);
    expect(data.itemReports).toHaveLength(1);
    expect(data.submissions).toEqual([
      expect.objectContaining({ title: "Synthetic member submission" }),
    ]);
    const empty = await exportAccountData(db, OTHER, "p38-export-empty");
    expect(empty.account.name).toBe("");
    expect(empty.roadmapAdditions).toEqual([]);
    expect(empty.interviews).toEqual([]);
    expect(empty.support).toEqual([]);
    expect(JSON.stringify(data)).not.toMatch(
      /api[_-]?key|provider[_-]?key|secret/i,
    );
    const audit = await db
      .select()
      .from(schema.accountAuditEvents)
      .where(eq(schema.accountAuditEvents.requestId, "p38-export-1"));
    expect(audit[0]).toMatchObject({
      userId: USER,
      eventType: "data_exported",
    });
  });

  it("enforces confirmation ownership, deletes cascades, and retains immutable audit", async () => {
    await expect(
      deleteAccount(db, USER, "p38-member@example.invalid", {
        confirmEmail: "wrong@example.invalid",
        requestId: "p38-delete-wrong",
      }),
    ).rejects.toEqual(
      new AccountError("BAD_REQUEST", "accountDeleteConfirmMismatch"),
    );
    await expect(
      deleteAccount(
        db,
        "38000000-0000-4000-8000-000000000199",
        "missing@example.invalid",
        {
          confirmEmail: "missing@example.invalid",
          requestId: "p38-delete-missing",
        },
      ),
    ).rejects.toEqual(new AccountError("NOT_FOUND", "notFound"));
    await sql`create table p38_delete_restrict (user_id uuid primary key references users(id) on delete restrict)`;
    await sql`insert into p38_delete_restrict (user_id) values (${OTHER})`;
    await expect(
      deleteAccount(db, OTHER, "p38-other@example.invalid", {
        confirmEmail: "p38-other@example.invalid",
        requestId: "p38-delete-blocked",
      }),
    ).rejects.toEqual(new AccountError("CONFLICT", "accountDeleteBlocked"));
    await sql`drop table p38_delete_restrict`;
    await sql`create function p38_reject_delete() returns trigger language plpgsql as $$ begin raise exception 'synthetic failure'; end $$`;
    await sql`create trigger p38_reject_delete before delete on users for each row when (old.id = '38000000-0000-4000-8000-000000000102'::uuid) execute function p38_reject_delete()`;
    const unexpected = await deleteAccount(
      db,
      OTHER,
      "p38-other@example.invalid",
      {
        confirmEmail: "p38-other@example.invalid",
        requestId: "p38-delete-error",
      },
    ).catch((error: unknown) => error);
    expect(unexpected).toBeInstanceOf(Error);
    expect(unexpected).not.toBeInstanceOf(AccountError);
    const directCodeDb = new Proxy(db, {
      get(target, property, receiver) {
        if (property === "transaction") {
          return async () => {
            throw Object.assign(new Error("synthetic direct error"), {
              code: "P38",
            });
          };
        }
        return Reflect.get(target, property, receiver);
      },
    });
    const directCodeError = await deleteAccount(
      directCodeDb as typeof db,
      OTHER,
      "p38-other@example.invalid",
      {
        confirmEmail: "p38-other@example.invalid",
        requestId: "p38-delete-direct-error",
      },
    ).catch((error: unknown) => error);
    expect(directCodeError).toMatchObject({ code: "P38" });
    await sql`drop trigger p38_reject_delete on users`;
    await sql`drop function p38_reject_delete()`;
    await expect(
      deleteAccount(db, USER, "p38-member@example.invalid", {
        confirmEmail: " P38-MEMBER@EXAMPLE.INVALID ",
        requestId: "p38-delete-1",
      }),
    ).resolves.toEqual({ deleted: true });
    expect(
      await db.select().from(schema.users).where(eq(schema.users.id, USER)),
    ).toEqual([]);
    expect(
      await db
        .select()
        .from(schema.memberRoadmapListings)
        .where(eq(schema.memberRoadmapListings.userId, USER)),
    ).toEqual([]);
    expect(
      (
        await db
          .select()
          .from(schema.listings)
          .where(eq(schema.listings.id, LISTING))
      )[0]?.upvotes,
    ).toBe(0);
    const [submission] = await db
      .select()
      .from(schema.submissions)
      .where(eq(schema.submissions.statusTokenHash, "p38-status-token-hash"));
    expect(submission).toMatchObject({
      submitterUserId: null,
      submitterEmail: null,
    });
    expect(submission?.submitterDeletedAt).toBeInstanceOf(Date);
    const audit = await db
      .select()
      .from(schema.accountAuditEvents)
      .where(eq(schema.accountAuditEvents.requestId, "p38-delete-1"));
    expect(audit[0]).toMatchObject({
      userId: USER,
      eventType: "account_deleted",
    });
    await expect(
      sql`delete from prepkit_account_audit_events where request_id='p38-delete-1'`,
    ).rejects.toThrow();
  });
});
