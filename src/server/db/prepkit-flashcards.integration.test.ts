// @vitest-environment node
import { execFileSync } from "node:child_process";

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import * as schema from "@/server/db/schema";
import { deleteAccount, exportAccountData } from "@/server/prepkit/account";
import {
  FlashcardError,
  flashcardProgressFor,
  markFlashcard,
  mergeGuestFlashcards,
} from "@/server/prepkit/flashcards";
import { applyTestSchema } from "@/test/db-schema";
import { fixtureQuestion } from "@/test/fixtures/original-questions";

/**
 * Prompt 68 database contract for flashcard progress: version-checked
 * marks, request-id replay, the all-or-nothing guest merge with its
 * audited replay, isolation between members, approved PrepKit-written
 * questions only, account export, and removal with the account.
 */
const databaseUrl = process.env.TEST_DATABASE_URL;
const A = "68500000-0000-4000-8000-00000000000a";
const B = "68500000-0000-4000-8000-00000000000b";
const EMAIL_A = "p68-flashcards-a@example.invalid";
const now = new Date("2026-12-13T12:00:00.000Z");

let sql: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle<typeof schema>>;

async function question(
  slug: string,
  status: "approved" | "pending" = "approved",
) {
  const value = fixtureQuestion(slug);
  await db.insert(schema.originalQuestions).values({
    slug,
    kind: value.kind,
    topicId: value.topicId,
    patternId: value.patternId,
    languageId: value.languageId,
    roleIds: value.roleIds,
    difficulty: value.difficulty,
    snippet: value.snippet,
    copies: value.copies,
    contentHash: slug
      .padEnd(64, "0")
      .slice(0, 64)
      .replace(/[^a-f0-9]/g, "a"),
    status,
    reviewedAt: now,
  });
}

const rows = async (user: string) =>
  sql<
    { slug: string; status: string; review_count: number; version: number }[]
  >`
    select q.slug, f.status, f.review_count, f.version
    from prepkit_flashcard_progress f
    join prepkit_original_questions q on q.id = f.question_id
    where f.user_id = ${user} order by q.slug`;

beforeAll(async () => {
  if (!databaseUrl)
    throw new Error("TEST_DATABASE_URL is required for prompt 68 tests");
  sql = postgres(databaseUrl, { max: 5, prepare: false });
  await applyTestSchema(sql);
  execFileSync(process.execPath, ["scripts/seed-prepkit-registries.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
  db = drizzle(sql, { schema });
  await sql`
    insert into users (id, email, email_verified, role) values
      (${A}, ${EMAIL_A}, true, 'user'),
      (${B}, 'p68-flashcards-b@example.invalid', true, 'user')`;
  for (const slug of ["p68-card-one", "p68-card-two", "p68-card-three"])
    await question(slug);
  await question("p68-card-pending", "pending");
}, 60_000);

afterAll(async () => {
  await sql?.end({ timeout: 5 });
});

describe.sequential("prompt 68 flashcard progress", () => {
  it("marks a card, then version-checks the next mark", async () => {
    const first = await markFlashcard(db, A, {
      slug: "p68-card-one",
      status: "review",
      expectedVersion: 0,
      requestId: "p68-mark-0001",
    });
    expect(first).toMatchObject({
      slug: "p68-card-one",
      status: "review",
      reviewCount: 1,
      version: 1,
    });
    const second = await markFlashcard(db, A, {
      slug: "p68-card-one",
      status: "known",
      expectedVersion: 1,
      requestId: "p68-mark-0002",
    });
    expect(second).toMatchObject({
      status: "known",
      reviewCount: 2,
      version: 2,
    });
    // A stale version from another tab is a conflict and changes nothing.
    await expect(
      markFlashcard(db, A, {
        slug: "p68-card-one",
        status: "review",
        expectedVersion: 1,
        requestId: "p68-mark-0003",
      }),
    ).rejects.toEqual(new FlashcardError("CONFLICT"));
    expect(await rows(A)).toEqual([
      { slug: "p68-card-one", status: "known", review_count: 2, version: 2 },
    ]);
  });

  it("replays the same request as a no-op", async () => {
    const replay = await markFlashcard(db, A, {
      slug: "p68-card-one",
      status: "known",
      expectedVersion: 1,
      requestId: "p68-mark-0002",
    });
    expect(replay).toMatchObject({
      status: "known",
      reviewCount: 2,
      version: 2,
    });
    expect(await rows(A)).toEqual([
      { slug: "p68-card-one", status: "known", review_count: 2, version: 2 },
    ]);
  });

  it("refuses an unapproved or unknown question and a catalog slug", async () => {
    for (const slug of ["p68-card-pending", "p68-card-missing"])
      await expect(
        markFlashcard(db, A, {
          slug,
          status: "known",
          expectedVersion: 0,
          requestId: `p68-mark-${slug}`,
        }),
      ).rejects.toEqual(new FlashcardError("NOT_FOUND"));
    expect(await rows(A)).toHaveLength(1);
  });

  it("keeps members apart: reads, marks and crafted slugs touch only the caller", async () => {
    // B marks the same question A has; A's row is untouched.
    await markFlashcard(db, B, {
      slug: "p68-card-one",
      status: "review",
      expectedVersion: 0,
      requestId: "p68-mark-b-0001",
    });
    expect(await flashcardProgressFor(db, B, ["p68-card-one"])).toEqual([
      expect.objectContaining({ status: "review", version: 1 }),
    ]);
    expect(await flashcardProgressFor(db, A, ["p68-card-one"])).toEqual([
      expect.objectContaining({ status: "known", version: 2 }),
    ]);
    // B cannot see or replay A's request id against A's row.
    expect(
      await flashcardProgressFor(db, B, ["p68-card-two", "p68-card-three"]),
    ).toEqual([]);
    await expect(
      markFlashcard(db, B, {
        slug: "p68-card-one",
        status: "known",
        expectedVersion: 2,
        requestId: "p68-mark-0002",
      }),
    ).rejects.toEqual(new FlashcardError("CONFLICT"));
    expect(await rows(A)).toEqual([
      { slug: "p68-card-one", status: "known", review_count: 2, version: 2 },
    ]);
  });

  it("merges guest marks: newer time wins, unknown slugs are skipped, all or nothing", async () => {
    const result = await mergeGuestFlashcards(
      db,
      A,
      "flashcard-merge-p68-1",
      [
        // Older than A's stored mark: the account keeps its own.
        {
          slug: "p68-card-one",
          status: "review",
          reviewCount: 5,
          updatedAt: "2020-01-01T00:00:00.000Z",
        },
        {
          slug: "p68-card-two",
          status: "review",
          reviewCount: 3,
          updatedAt: "2026-12-13T11:00:00.000Z",
        },
        // A clock in the future is clamped to the server's time.
        {
          slug: "p68-card-three",
          status: "known",
          reviewCount: 1,
          updatedAt: "2099-01-01T00:00:00.000Z",
        },
        {
          slug: "p68-card-pending",
          status: "known",
          reviewCount: 1,
          updatedAt: "2026-12-13T11:00:00.000Z",
        },
        {
          slug: "p68-not-a-question",
          status: "known",
          reviewCount: 1,
          updatedAt: "2026-12-13T11:00:00.000Z",
        },
      ],
      now,
    );
    expect(result).toEqual({ merged: 2, kept: 1, skipped: 2 });
    expect(await rows(A)).toEqual([
      { slug: "p68-card-one", status: "known", review_count: 2, version: 2 },
      { slug: "p68-card-three", status: "known", review_count: 1, version: 1 },
      { slug: "p68-card-two", status: "review", review_count: 3, version: 1 },
    ]);
    const [three] = await sql<{ updated_at: Date }[]>`
      select f.updated_at from prepkit_flashcard_progress f
      join prepkit_original_questions q on q.id = f.question_id
      where f.user_id = ${A} and q.slug = 'p68-card-three'`;
    expect(new Date(three?.updated_at as Date).toISOString()).toBe(
      now.toISOString(),
    );
  });

  it("replays a merge by request id and refuses a changed payload", async () => {
    const replay = await mergeGuestFlashcards(
      db,
      A,
      "flashcard-merge-p68-1",
      [
        {
          slug: "p68-card-three",
          status: "known",
          reviewCount: 1,
          updatedAt: "2099-01-01T00:00:00.000Z",
        },
        {
          slug: "p68-card-one",
          status: "review",
          reviewCount: 5,
          updatedAt: "2020-01-01T00:00:00.000Z",
        },
        {
          slug: "p68-card-two",
          status: "review",
          reviewCount: 3,
          updatedAt: "2026-12-13T11:00:00.000Z",
        },
        {
          slug: "p68-card-pending",
          status: "known",
          reviewCount: 1,
          updatedAt: "2026-12-13T11:00:00.000Z",
        },
        {
          slug: "p68-not-a-question",
          status: "known",
          reviewCount: 1,
          updatedAt: "2026-12-13T11:00:00.000Z",
        },
      ],
      now,
    );
    expect(replay).toEqual({ merged: 2, kept: 1, skipped: 2 });
    await expect(
      mergeGuestFlashcards(db, A, "flashcard-merge-p68-1", [], now),
    ).rejects.toEqual(new FlashcardError("CONFLICT"));
    const audits = await sql<{ n: number }[]>`
      select count(*)::int as n from prepkit_member_retention_audit_events
      where user_id = ${A} and event_type = 'flashcard_merge'`;
    expect(audits[0]?.n).toBe(1);
  });

  it("rolls the whole merge back when one write fails", async () => {
    const before = await rows(B);
    await expect(
      mergeGuestFlashcards(
        db,
        B,
        "flashcard-merge-p68-bad",
        [
          {
            slug: "p68-card-two",
            status: "known",
            reviewCount: 1,
            updatedAt: "2026-12-13T11:00:00.000Z",
          },
          // Violates the row check (status), so the transaction aborts.
          {
            slug: "p68-card-three",
            status: "maybe" as never,
            reviewCount: 1,
            updatedAt: "2026-12-13T11:00:00.000Z",
          },
        ],
        now,
      ),
    ).rejects.toThrow();
    expect(await rows(B)).toEqual(before);
  });

  it("caps a merge at 500 entries", async () => {
    await expect(
      mergeGuestFlashcards(
        db,
        B,
        "flashcard-merge-p68-cap",
        Array.from({ length: 501 }, (_, i) => ({
          slug: `p68-cap-${i}`,
          status: "known" as const,
          reviewCount: 1,
          updatedAt: "2026-12-13T11:00:00.000Z",
        })),
        now,
      ),
    ).rejects.toEqual(new FlashcardError("BAD_REQUEST"));
  });

  it("exports the caller's marks without question text and removes them with the account", async () => {
    const exported = await exportAccountData(db, A, "p68-export-0001");
    expect(exported.flashcards).toHaveLength(3);
    expect(exported.flashcards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          questionSlug: "p68-card-one",
          status: "known",
        }),
        expect.objectContaining({
          questionSlug: "p68-card-two",
          status: "review",
        }),
        expect.objectContaining({
          questionSlug: "p68-card-three",
          status: "known",
        }),
      ]),
    );
    expect(JSON.stringify(exported.flashcards)).not.toContain(
      "Fixture question",
    );
    await deleteAccount(db, A, EMAIL_A, {
      confirmEmail: EMAIL_A,
      requestId: "p68-delete-0001",
    });
    expect(await rows(A)).toEqual([]);
    // The other member's marks stay.
    expect((await rows(B)).length).toBeGreaterThan(0);
  });
});
