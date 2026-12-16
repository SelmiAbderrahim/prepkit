// @vitest-environment node
import { execFileSync } from "node:child_process";
import http from "node:http";
import type { AddressInfo } from "node:net";

import { getTableConfig } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { SubmissionProposal } from "@/lib/prepkit/submissions";
import * as schema from "@/server/db/schema";
import {
  __getEmailOutbox,
  __resetEmailOutbox,
  __setEmailClientForTesting,
  createInMemoryClient,
} from "@/server/email";
import {
  BADGE_RECHECK_MS,
  BADGE_RETRY_MS,
  checkBadgeForStatusToken,
  checkSubmissionBadge,
  runDueBadgeChecks,
} from "@/server/prepkit/submission-badges";
import {
  createSubmission,
  decideSubmission,
  moderationQueue,
  resubmitSubmission,
  submissionByStatusToken,
  submissionDuplicateHint,
  verifyGuestSubmission,
} from "@/server/prepkit/submissions";
import { applyTestSchema } from "@/test/db-schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const IDS = {
  moderator: "24000000-0000-4000-8000-000000001001",
  admin: "24000000-0000-4000-8000-000000001002",
  member: "24000000-0000-4000-8000-000000001003",
} as const;
const CLOCK = new Date("2026-09-26T08:00:00.000Z");

let sql: ReturnType<typeof postgres>;
let database: ReturnType<typeof drizzle<typeof schema>>;
let fixtureServer: http.Server;
let fixtureOrigin: string;
let fixtureHasBadge = true;
let serial = 0;

function seedRegistries() {
  execFileSync(process.execPath, ["scripts/seed-prepkit-registries.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: "utf8",
  });
}

function proposal(
  overrides: Partial<SubmissionProposal> = {},
): SubmissionProposal {
  serial += 1;
  return {
    title: `Synthetic submission ${serial}`,
    description: "Synthetic original fixture for submission integration tests.",
    url: `https://8.8.8.8/resource-${serial}`,
    publisherName: "Synthetic Fixture Publisher",
    type: "resource",
    difficulty: "medium",
    priceModel: "free",
    priceMinor: null,
    currency: null,
    disclosure: null,
    categories: ["algorithms"],
    tags: ["arrays"],
    roles: ["software-engineer"],
    languages: ["typescript"],
    originalContentConfirmed: true,
    ...overrides,
  };
}

async function createMemberSubmission(
  kind: "free_with_badge" | "paid" | "sponsored" = "free_with_badge",
  overrides: Partial<SubmissionProposal> = {},
) {
  const data = proposal({
    disclosure:
      kind === "free_with_badge" ? null : "Synthetic commercial disclosure.",
    ...overrides,
  });
  const result = await createSubmission(database, {
    proposal: data,
    listingKind: kind,
    locale: "en",
    member: { id: IDS.member, emailVerified: true },
    now: CLOCK,
  });
  if (result.kind !== "created")
    throw new Error("fixture unexpectedly duplicated");
  return { ...result, proposal: data };
}

beforeAll(async () => {
  if (!databaseUrl) {
    throw new Error(
      "TEST_DATABASE_URL is required for PrepKit submissions integration tests",
    );
  }
  sql = postgres(databaseUrl, { max: 12, prepare: false });
  await applyTestSchema(sql);
  seedRegistries();
  database = drizzle(sql, { schema });
  await sql`
    insert into users (id, email, email_verified, role)
    values
      (${IDS.moderator}, 'moderator@example.invalid', true, 'user'),
      (${IDS.admin}, 'admin@example.invalid', true, 'user'),
      (${IDS.member}, 'member@example.invalid', true, 'user')
  `;
  await sql`
    insert into prepkit_member_roles (user_id, role)
    values (${IDS.moderator}, 'moderator'), (${IDS.admin}, 'admin')
  `;
  fixtureServer = http.createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html" });
    response.end(
      fixtureHasBadge
        ? '<a data-prepkit-badge href="https://prepkit.example/en">PrepKit</a>'
        : "<p>Badge removed</p>",
    );
  });
  await new Promise<void>((resolve) =>
    fixtureServer.listen(0, "127.0.0.1", resolve),
  );
  fixtureOrigin = `http://fixture.local:${(fixtureServer.address() as AddressInfo).port}`;
}, 30_000);

beforeEach(() => {
  fixtureHasBadge = true;
  __resetEmailOutbox();
  __setEmailClientForTesting(createInMemoryClient());
});

afterAll(async () => {
  __setEmailClientForTesting(null);
  fixtureServer?.closeAllConnections();
  await new Promise<void>((resolve, reject) =>
    fixtureServer?.close((error) => (error ? reject(error) : resolve())),
  );
  await sql?.end({ timeout: 5 });
});

describe.sequential("PrepKit submission database contract", () => {
  it("rejects every invalid submitter, proposal, kind, and destination path", async () => {
    const valid = proposal();
    await expect(
      createSubmission(database, {
        proposal: { ...valid, title: "" },
        listingKind: "free_with_badge",
        locale: "en",
        member: { id: IDS.member, emailVerified: true },
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      createSubmission(database, {
        proposal: valid,
        listingKind: "free_with_badge",
        locale: "en",
        member: { id: IDS.member, emailVerified: false },
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      createSubmission(database, {
        proposal: valid,
        listingKind: "free_with_badge",
        locale: "en",
        member: null,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      createSubmission(database, {
        proposal: valid,
        listingKind: "paid",
        locale: "en",
        member: { id: IDS.member, emailVerified: true },
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      createSubmission(database, {
        proposal: { ...valid, url: "https://127.0.0.1/private" },
        listingKind: "free_with_badge",
        locale: "en",
        member: { id: IDS.member, emailVerified: true },
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      resubmitSubmission(database, {
        statusToken: "x".repeat(43),
        proposal: { ...valid, title: "" },
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("applies prompt 23 migrations, constraints, indexes, and append-only audit", async () => {
    const submissionForeignKeys = getTableConfig(
      schema.submissions,
    ).foreignKeys;
    expect(submissionForeignKeys).toHaveLength(2);
    expect(submissionForeignKeys.map((key) => key.getName())).toEqual([
      "prepkit_submissions_submitter_user_id_users_id_fk",
      "prepkit_submissions_listing_id_prepkit_listings_id_fk",
    ]);
    const migrations = await import("node:fs").then(({ readdirSync }) =>
      readdirSync("drizzle").filter((name) => name.endsWith(".sql")),
    );
    expect(migrations).toEqual(
      expect.arrayContaining([
        "0015_prepkit_submissions_moderation.sql",
        "0016_prepkit_moderation_audit_survival.sql",
      ]),
    );
    const indexes = await sql<{ indexname: string }[]>`
      select indexname from pg_indexes where tablename='prepkit_submissions'
    `;
    expect(indexes.map((row) => row.indexname)).toEqual(
      expect.arrayContaining([
        "prepkit_submissions_queue_idx",
        "prepkit_submissions_normalized_url_idx",
        "prepkit_submissions_badge_due_idx",
      ]),
    );
    const created = await createMemberSubmission();
    await expect(
      sql`update prepkit_moderation_events set notes='tampered' where submission_id=${created.id}`,
    ).rejects.toThrow(/append-only/i);
    await expect(
      sql`delete from prepkit_moderation_events where submission_id=${created.id}`,
    ).rejects.toThrow(/append-only/i);
    await expect(sql`truncate prepkit_moderation_events`).rejects.toThrow(
      /append-only/i,
    );
    await sql`delete from prepkit_submissions where id=${created.id}`;
    const [survived] = await sql<{ count: number }[]>`
      select count(*)::int as count from prepkit_moderation_events where submission_id=${created.id}
    `;
    expect(survived?.count).toBe(2);

    const invalidId = "24000000-0000-4000-8000-000000009991";
    const base = proposal();
    await expect(
      sql`insert into prepkit_submissions
        (id, submitter_email, status_token_hash, proposal, normalized_url, status, listing_kind, badge_status, locale)
        values (${invalidId}, 'UPPER@example.invalid', 'status-upper', ${JSON.stringify(base)}::jsonb, ${base.url}, 'draft', 'free_with_badge', 'pending', 'en')`,
    ).rejects.toThrow(/identity_check/i);
    await expect(
      sql`insert into prepkit_submissions
        (id, submitter_email, status_token_hash, proposal, normalized_url, status, listing_kind, badge_status, locale)
        values (${invalidId}, 'guest@example.invalid', 'status-pending', ${JSON.stringify(base)}::jsonb, ${base.url}, 'pending', 'free_with_badge', 'pending', 'en')`,
    ).rejects.toThrow(/guest_pending_check/i);
  });

  it("normalizes and deduplicates concurrent pending submissions and approved listings", async () => {
    const data = proposal({
      url: "https://8.8.8.8/Dedupe/?utm_source=test&b=2&a=1",
    });
    const input = {
      proposal: data,
      listingKind: "free_with_badge" as const,
      locale: "en" as const,
      member: { id: IDS.member, emailVerified: true },
      now: CLOCK,
    };
    const [first, second] = await Promise.all([
      createSubmission(database, input),
      createSubmission(database, {
        ...input,
        proposal: { ...data, url: "https://8.8.8.8/Dedupe?a=1&b=2&fbclid=x" },
      }),
    ]);
    expect([first.kind, second.kind].sort()).toEqual(["created", "duplicate"]);
    const duplicate = first.kind === "duplicate" ? first : second;
    expect(duplicate).toMatchObject({
      kind: "duplicate",
      target: { targetType: "submission", status: "pending" },
    });
    await expect(
      submissionDuplicateHint(database, "not a url"),
    ).resolves.toEqual({ kind: "none" });
    await expect(submissionDuplicateHint(database, data.url)).resolves.toEqual({
      kind: "in_review",
    });

    const paid = await createMemberSubmission("paid");
    const approved = await decideSubmission(database, {
      id: paid.id,
      actorId: IDS.admin,
      decision: "approved",
      notes: null,
      idempotencyKey: "approve-dedupe-listing",
      now: CLOCK,
    });
    const listingDuplicate = await createSubmission(database, {
      ...input,
      proposal: { ...paid.proposal, url: `${paid.proposal.url}?utm_medium=x` },
    });
    expect(listingDuplicate).toMatchObject({
      kind: "duplicate",
      target: { targetType: "listing", id: approved.listingId },
    });
    await expect(
      submissionDuplicateHint(database, paid.proposal.url),
    ).resolves.toMatchObject({
      kind: "listing",
      slug: expect.any(String),
      title: paid.proposal.title,
    });
    await sql`update prepkit_listings set status='retired' where id=${approved.listingId}`;
    await expect(
      submissionDuplicateHint(database, paid.proposal.url),
    ).resolves.toEqual({ kind: "in_review" });
    await expect(
      submissionDuplicateHint(database, "https://8.8.8.8/not-known"),
    ).resolves.toEqual({ kind: "none" });
  });

  it("reissues a guest code for the same email and frees a URL once an unconfirmed draft expires", async () => {
    // Prompt 58 (D33, from prompts 23 and 41): an unconfirmed guest draft
    // used to hold its URL for ever, so a reload at the code step or an
    // expired code left the submitter with no way forward.
    const data = proposal();
    const guest = (email: string, now: Date, overrides = {}) =>
      createSubmission(database, {
        proposal: { ...data, ...overrides },
        listingKind: "free_with_badge",
        locale: "en",
        member: null,
        email,
        now,
      });
    const lastCode = () =>
      __getEmailOutbox()
        .at(-1)
        ?.text.match(/[A-Za-z0-9_-]{43}/)?.[0] ?? "";

    const first = await guest("reload@example.invalid", CLOCK);
    if (first.kind !== "created") throw new Error("reissue fixture duplicate");
    const firstCode = lastCode();

    // A different guest cannot take over a draft that can still be confirmed.
    await expect(
      guest("other@example.invalid", new Date(CLOCK.getTime() + 60_000)),
    ).resolves.toMatchObject({
      kind: "duplicate",
      target: { targetType: "submission", status: "draft" },
    });

    // The same guest sends it again: same row, fresh code, fresh status link.
    const again = await guest(
      " Reload@Example.invalid ",
      new Date(CLOCK.getTime() + 2 * 60_000),
      { title: "Corrected synthetic title" },
    );
    expect(again).toMatchObject({
      kind: "created",
      id: first.id,
      status: "draft",
      verificationSent: true,
    });
    if (again.kind !== "created") throw new Error("unreachable");
    expect(again.statusToken).not.toBe(first.statusToken);
    const secondCode = lastCode();
    expect(secondCode).not.toBe(firstCode);
    const later = new Date(CLOCK.getTime() + 3 * 60_000);
    await expect(
      verifyGuestSubmission(database, firstCode, later),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      submissionByStatusToken(database, first.statusToken),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // A draft is confirmed, never resubmitted.
    await expect(
      resubmitSubmission(database, {
        statusToken: again.statusToken,
        proposal: data,
        now: later,
      }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      reason: "invalid_transition",
    });
    await expect(
      verifyGuestSubmission(database, secondCode, later),
    ).resolves.toEqual({ id: first.id, status: "pending" });
    await expect(
      submissionByStatusToken(database, again.statusToken),
    ).resolves.toMatchObject({
      id: first.id,
      status: "pending",
      proposal: { title: "Corrected synthetic title" },
    });
    const actions = await sql<{ action: string }[]>`
      select action from prepkit_moderation_events
      where submission_id=${first.id} order by created_at, id`;
    expect(actions.map((row) => row.action)).toEqual([
      "created",
      "verification_reissued",
      "email_verified",
    ]);
    // Once it is in review the URL is held, even for the same email.
    await expect(guest("reload@example.invalid", later)).resolves.toMatchObject(
      {
        kind: "duplicate",
        target: { targetType: "submission", status: "pending" },
      },
    );

    // An unconfirmed draft stops holding its URL when its code expires.
    const stale = proposal();
    const abandoned = await createSubmission(database, {
      proposal: stale,
      listingKind: "free_with_badge",
      locale: "en",
      member: null,
      email: "abandoned@example.invalid",
      now: CLOCK,
    });
    if (abandoned.kind !== "created")
      throw new Error("expiry fixture duplicate");
    const abandonedCode = lastCode();
    const afterExpiry = new Date(CLOCK.getTime() + 31 * 60_000);
    const replacement = await createSubmission(database, {
      proposal: stale,
      listingKind: "free_with_badge",
      locale: "en",
      member: { id: IDS.member, emailVerified: true },
      now: afterExpiry,
    });
    expect(replacement).toMatchObject({ kind: "created", status: "pending" });
    if (replacement.kind !== "created") throw new Error("unreachable");
    expect(replacement.id).not.toBe(abandoned.id);
    await expect(
      verifyGuestSubmission(database, abandonedCode, afterExpiry),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const [left] = await sql<{ status: string }[]>`
      select status from prepkit_submissions where id=${abandoned.id}`;
    expect(left?.status).toBe("draft");
  });

  it("validates guest email tokens, expiry, replay, private status, and resubmission", async () => {
    const created = await createSubmission(database, {
      proposal: proposal(),
      listingKind: "free_with_badge",
      locale: "ar",
      member: null,
      email: " Guest@Example.invalid ",
      now: CLOCK,
    });
    if (created.kind !== "created") throw new Error("guest fixture duplicate");
    expect(created.status).toBe("draft");
    expect(__getEmailOutbox()[0]).toMatchObject({
      to: "guest@example.invalid",
      locale: "ar",
      kind: "submissionVerify",
    });
    const verificationToken =
      __getEmailOutbox()[0]?.text.match(/[A-Za-z0-9_-]{43}/)?.[0];
    expect(verificationToken).toBeTruthy();
    const [tokenRow] = await sql<{ token: string }[]>`
      select email_verification_token_hash as token from prepkit_submissions where id=${created.id}
    `;
    expect(tokenRow?.token).not.toContain(created.statusToken);
    await expect(
      verifyGuestSubmission(database, "wrong-token", CLOCK),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      verifyGuestSubmission(database, created.statusToken, CLOCK),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const status = await submissionByStatusToken(database, created.statusToken);
    expect(status).toMatchObject({ id: created.id, status: "draft" });
    await expect(
      submissionByStatusToken(database, "wrong-status-token"),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      verifyGuestSubmission(database, verificationToken ?? "", CLOCK),
    ).resolves.toEqual({ id: created.id, status: "pending" });
    await expect(
      verifyGuestSubmission(database, verificationToken ?? "", CLOCK),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    const expiring = await createSubmission(database, {
      proposal: proposal(),
      listingKind: "free_with_badge",
      locale: "en",
      member: null,
      email: "expired@example.invalid",
      now: CLOCK,
    });
    if (expiring.kind !== "created")
      throw new Error("expiry fixture duplicate");
    const expiringToken = __getEmailOutbox()
      .at(-1)
      ?.text.match(/[A-Za-z0-9_-]{43}/)?.[0];
    await expect(
      verifyGuestSubmission(
        database,
        expiringToken ?? "",
        new Date(CLOCK.getTime() + 31 * 60_000),
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    const paidGuest = await createSubmission(database, {
      proposal: proposal({
        disclosure: "Synthetic commercial disclosure.",
      }),
      listingKind: "paid",
      locale: "en",
      member: null,
      email: "paid-guest@example.invalid",
      now: CLOCK,
    });
    if (paidGuest.kind !== "created")
      throw new Error("paid guest fixture duplicate");
    const paidGuestToken = __getEmailOutbox()
      .at(-1)
      ?.text.match(/[A-Za-z0-9_-]{43}/)?.[0];
    await expect(
      verifyGuestSubmission(database, paidGuestToken ?? "", CLOCK),
    ).resolves.toEqual({ id: paidGuest.id, status: "pending" });
    await expect(
      decideSubmission(database, {
        id: paidGuest.id,
        actorId: IDS.moderator,
        decision: "rejected",
        notes: "Synthetic rejection note.",
        idempotencyKey: "paid-guest-rejection",
        now: CLOCK,
      }),
    ).resolves.toMatchObject({ status: "rejected" });

    const changes = await createMemberSubmission();
    await decideSubmission(database, {
      id: changes.id,
      actorId: IDS.moderator,
      decision: "needs_changes",
      notes: "Clarify the source.",
      idempotencyKey: "needs-resubmit",
      now: CLOCK,
    });
    await expect(
      resubmitSubmission(database, {
        statusToken: changes.statusToken,
        proposal: {
          ...changes.proposal,
          title: "Revised synthetic submission",
        },
        now: new Date(CLOCK.getTime() + 1000),
      }),
    ).resolves.toMatchObject({ kind: "updated", status: "pending" });
    await expect(
      resubmitSubmission(database, {
        statusToken: changes.statusToken,
        proposal: changes.proposal,
      }),
    ).rejects.toMatchObject({ reason: "invalid_transition" });

    const duplicateChanges = await createMemberSubmission();
    await decideSubmission(database, {
      id: duplicateChanges.id,
      actorId: IDS.moderator,
      decision: "needs_changes",
      notes: "Use the canonical URL.",
      idempotencyKey: "duplicate-resubmit-state",
      now: CLOCK,
    });
    await expect(
      resubmitSubmission(database, {
        statusToken: duplicateChanges.statusToken,
        proposal: changes.proposal,
      }),
    ).resolves.toMatchObject({ kind: "duplicate" });

    const paidChanges = await createMemberSubmission("paid");
    await decideSubmission(database, {
      id: paidChanges.id,
      actorId: IDS.moderator,
      decision: "needs_changes",
      notes: "Revise the description.",
      idempotencyKey: "paid-resubmit-state",
      now: CLOCK,
    });
    await expect(
      resubmitSubmission(database, {
        statusToken: paidChanges.statusToken,
        proposal: { ...paidChanges.proposal, title: "Revised paid fixture" },
      }),
    ).resolves.toMatchObject({ kind: "updated", status: "pending" });
    await expect(
      resubmitSubmission(database, {
        statusToken: "x".repeat(43),
        proposal: changes.proposal,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("filters and cursor-pages the queue deterministically at the age boundary", async () => {
    const first = await createMemberSubmission("free_with_badge");
    const second = await createMemberSubmission("paid");
    const third = await createMemberSubmission("free_with_badge");
    await sql`update prepkit_submissions set created_at=${new Date(CLOCK.getTime() - 48 * 60 * 60_000).toISOString()} where id=${first.id}`;
    await sql`update prepkit_submissions set created_at=${new Date(CLOCK.getTime() - 24 * 60 * 60_000).toISOString()} where id=${second.id}`;
    await sql`update prepkit_submissions set created_at=${new Date(CLOCK.getTime() - 1).toISOString()} where id=${third.id}`;
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(CLOCK.getTime());
    const old = await moderationQueue(database, {
      status: "pending",
      olderThanHours: 24,
      limit: 100,
    });
    expect(old.items.map((item) => item.id)).toEqual(
      expect.arrayContaining([first.id, second.id]),
    );
    expect(old.items.map((item) => item.id)).not.toContain(third.id);
    await expect(
      moderationQueue(database, { limit: 100 }),
    ).resolves.toMatchObject({ items: expect.any(Array) });
    const free = await moderationQueue(database, {
      status: "pending",
      listingKind: "free_with_badge",
      limit: 1,
    });
    expect(free.items).toHaveLength(1);
    expect(free.nextCursor).toBeTruthy();
    const next = await moderationQueue(database, {
      status: "pending",
      listingKind: "free_with_badge",
      limit: 100,
      cursor: free.nextCursor ?? undefined,
    });
    expect(next.items.map((item) => item.id)).not.toContain(free.items[0]?.id);
    await expect(
      moderationQueue(database, { limit: 10, cursor: "bad" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    nowSpy.mockRestore();
  });

  it("enforces moderator/admin roles, required notes, kind rules, and idempotent approval", async () => {
    const free = await createMemberSubmission();
    await expect(
      decideSubmission(database, {
        id: free.id,
        actorId: IDS.member,
        decision: "approved",
        notes: null,
        idempotencyKey: "member-denied",
        now: CLOCK,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      decideSubmission(database, {
        id: free.id,
        actorId: IDS.moderator,
        decision: "rejected",
        notes: " ",
        idempotencyKey: "missing-note",
        now: CLOCK,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      decideSubmission(database, {
        id: free.id,
        actorId: IDS.moderator,
        decision: "approved",
        notes: null,
        idempotencyKey: "badge-required",
        now: CLOCK,
      }),
    ).resolves.toMatchObject({ status: "approved" });

    const paid = await createMemberSubmission("paid");
    const input = {
      id: paid.id,
      actorId: IDS.moderator,
      decision: "approved" as const,
      notes: "Reviewed synthetic resource.",
      idempotencyKey: "approve-once",
      now: CLOCK,
    };
    const [approved, replay] = await Promise.all([
      decideSubmission(database, input),
      decideSubmission(database, input),
    ]);
    expect(approved.listingId).toBeTruthy();
    expect(replay.listingId).toBe(approved.listingId);
    expect([approved.replayed, replay.replayed].sort()).toEqual([false, true]);
    const [counts] = await sql<{ listings: number; events: number }[]>`
      select
        (select count(*)::int from prepkit_listings where id=${approved.listingId}) as listings,
        (select count(*)::int from prepkit_moderation_events where submission_id=${paid.id} and action='approved') as events
    `;
    expect(counts).toEqual({ listings: 1, events: 1 });
    const [listing] = await sql<
      { sponsored: boolean; disclosure: string | null }[]
    >`
      select sponsored, disclosure from prepkit_listings where id=${approved.listingId}
    `;
    expect(listing).toEqual({
      sponsored: true,
      disclosure: "Synthetic commercial disclosure.",
    });
    expect(__getEmailOutbox().at(-1)?.text).not.toMatch(/moderator|admin/i);
    await expect(
      decideSubmission(database, { ...input, notes: "Changed retry" }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(decideSubmission(database, input)).resolves.toMatchObject({
      replayed: true,
    });
    await expect(
      decideSubmission(database, {
        ...input,
        id: "24000000-0000-4000-8000-000000009999",
        idempotencyKey: "missing-submission",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      decideSubmission(database, {
        ...input,
        decision: "rejected",
        notes: "A second terminal decision is illegal.",
        idempotencyKey: "invalid-terminal-transition",
      }),
    ).rejects.toMatchObject({ reason: "invalid_transition" });
  });

  it("checks local badges, flags disappearance without deleting, and bounds due work", async () => {
    const free = await createMemberSubmission();
    await sql`
      update prepkit_submissions
      set normalized_url=${fixtureOrigin}, badge_next_check_at=${CLOCK.toISOString()}
      where id=${free.id}
    `;
    const options = {
      canonicalUrl: "https://prepkit.example",
      now: () => CLOCK,
      allowPrivateTestAddresses: true,
      lookup: async () => [{ address: "127.0.0.1", family: 4 as const }],
    };
    await expect(
      checkSubmissionBadge(database, free.id, options),
    ).resolves.toEqual({
      passed: true,
      status: "passed",
    });
    const [passed] = await sql<
      {
        badge_status: string;
        next_check: Date;
        verified_at: Date;
      }[]
    >`
      select badge_status, badge_next_check_at as next_check,
        badge_verified_at as verified_at
      from prepkit_submissions where id=${free.id}
    `;
    expect(passed?.badge_status).toBe("passed");
    expect(new Date(passed?.verified_at ?? 0).getTime()).toBe(CLOCK.getTime());
    expect(new Date(passed?.next_check ?? 0).getTime()).toBe(
      CLOCK.getTime() + BADGE_RECHECK_MS,
    );
    const approved = await decideSubmission(database, {
      id: free.id,
      actorId: IDS.admin,
      decision: "approved",
      notes: null,
      idempotencyKey: "approve-badge-fixture",
      now: CLOCK,
    });
    await expect(
      checkBadgeForStatusToken(database, free.statusToken, options),
    ).resolves.toEqual({ status: "passed", verifiedAt: CLOCK });
    fixtureHasBadge = false;
    const recheckAt = new Date(CLOCK.getTime() + BADGE_RECHECK_MS);
    await checkSubmissionBadge(database, free.id, {
      ...options,
      now: () => recheckAt,
    });
    const [missing] = await sql<
      {
        badge_review_required: boolean;
        badge_status: string;
        next_check: Date;
        listing_count: number;
      }[]
    >`
      select s.badge_review_required, s.badge_status,
        s.badge_next_check_at as next_check,
        (select count(*)::int from prepkit_listings l where l.id=${approved.listingId}) as listing_count
      from prepkit_submissions s where s.id=${free.id}
    `;
    expect(missing).toMatchObject({
      badge_review_required: true,
      badge_status: "missing",
      listing_count: 1,
    });
    expect(new Date(missing?.next_check ?? 0).getTime()).toBe(
      recheckAt.getTime() + BADGE_RETRY_MS,
    );

    const dueA = await createMemberSubmission();
    const dueB = await createMemberSubmission();
    await sql`
      update prepkit_submissions set normalized_url=${fixtureOrigin}, badge_next_check_at=${CLOCK.toISOString()}
      where id in (${dueA.id}, ${dueB.id})
    `;
    fixtureHasBadge = true;
    const batch = await runDueBadgeChecks(database, { ...options, limit: 1 });
    expect(batch).toHaveLength(1);
    const repeat = await runDueBadgeChecks(database, {
      ...options,
      limit: 100,
    });
    expect(repeat.map((item) => item.id)).not.toContain(batch[0]?.id);
  });

  it("rejects badge checks for missing/commercial submissions", async () => {
    const paid = await createMemberSubmission("sponsored");
    await expect(
      checkBadgeForStatusToken(database, paid.statusToken),
    ).rejects.toThrow("submission_not_found");
    await expect(
      checkBadgeForStatusToken(database, "missing-private-status-token"),
    ).rejects.toThrow("submission_not_found");
    await expect(
      checkSubmissionBadge(database, paid.id, {
        canonicalUrl: "https://prepkit.example",
      }),
    ).rejects.toThrow("submission_not_found");
    await expect(
      checkSubmissionBadge(database, "24000000-0000-4000-8000-000000009999", {
        canonicalUrl: "https://prepkit.example",
      }),
    ).rejects.toThrow("submission_not_found");

    const free = await createMemberSubmission();
    const previousUrl = process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;
    await expect(checkSubmissionBadge(database, free.id)).rejects.toThrow(
      "canonical_url_missing",
    );
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = previousUrl;

    await sql`
      update prepkit_submissions
      set normalized_url=${fixtureOrigin}, badge_review_required=true
      where id=${free.id}
    `;
    await expect(
      checkSubmissionBadge(database, free.id, {
        canonicalUrl: "https://prepkit.example",
        allowPrivateTestAddresses: true,
        lookup: async () => {
          throw "synthetic resolver failure";
        },
      }),
    ).resolves.toEqual({ passed: false, status: "error" });
    const [errored] = await sql<{ reason: string; review_required: boolean }[]>`
      select badge_failure_reason as reason,
        badge_review_required as review_required
      from prepkit_submissions where id=${free.id}
    `;
    expect(errored).toEqual({
      reason: "fetch_failed",
      review_required: true,
    });

    const neverVerified = await createMemberSubmission();
    await decideSubmission(database, {
      id: neverVerified.id,
      actorId: IDS.admin,
      decision: "approved",
      notes: null,
      idempotencyKey: "approve-never-verified-badge",
      now: CLOCK,
    });
    await sql`
      update prepkit_submissions set normalized_url=${fixtureOrigin}
      where id=${neverVerified.id}
    `;
    fixtureHasBadge = false;
    await expect(
      checkBadgeForStatusToken(database, neverVerified.statusToken, {
        canonicalUrl: "https://prepkit.example",
        allowPrivateTestAddresses: true,
        lookup: async () => [{ address: "127.0.0.1", family: 4 as const }],
        now: () => CLOCK,
      }),
    ).resolves.toEqual({ status: "missing", verifiedAt: null });
    await sql`update prepkit_submissions set badge_next_check_at=null`;
    await expect(runDueBadgeChecks(database)).resolves.toEqual([]);
  });
});
