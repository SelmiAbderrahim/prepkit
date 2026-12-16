import { execFileSync } from "node:child_process";
// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import * as schema from "@/server/db/schema";
import { applyTestSchema } from "@/test/db-schema";

const models = vi.hoisted(() => vi.fn(async () => ["recorded/text"]));
vi.mock("@/server/prepkit/interview-providers", () => ({
  interviewModels: models,
  // P2.4 (concurrent): session creation reads the shared eligible catalog.
  eligibleInterviewModels: async () => ({
    models: (await models()).map((id) => ({ id, label: id })),
    stale: false,
    fetchedAt: "2026-10-03T00:00:00.000Z",
  }),
}));

import { interviewHistory, interviewTrends } from "@/server/prepkit/account";
import {
  practiceQuestion,
  questionCatalog,
  questionCatalogFacets,
  randomCatalogQuestion,
} from "@/server/prepkit/company-questions";
import {
  createInterview,
  deleteInterview,
  recentPracticeQuestionIds,
} from "@/server/prepkit/interview";

/**
 * Prompt 61 P2.3 / P2.11 database contract: the public question catalog
 * reads approved questions only, company filters come only from
 * `prepkit_company_questions` evidence, Random respects the member's last 40
 * catalog questions, and history/trends are keyset-paged and owner-scoped.
 * Before prompt 61 none of these reads existed and sessions had no
 * `question_id`.
 */
const databaseUrl = process.env.TEST_DATABASE_URL;
const USER_A = "61000000-0000-4000-8000-00000000000a";
const USER_B = "61000000-0000-4000-8000-00000000000b";
const commit = "d".repeat(40);

let sql: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle<typeof schema>>;
const ids: Record<string, string> = {};

function required<T>(value: T | undefined | null): T {
  if (value === undefined || value === null)
    throw new Error("Required synthetic fixture missing");
  return value;
}

async function insertQuestion(
  slug: string,
  topicId: string,
  difficulty: string,
  status: "approved" | "pending" | "retired" = "approved",
  title = `Synthetic ${slug}`,
) {
  const [row] = await db
    .insert(schema.questions)
    .values({
      slug,
      title,
      body: null,
      topicId,
      patternId: "two-pointers",
      difficulty,
      externalUrl: `https://example.invalid/problems/${slug}`,
      source: "Synthetic fixture",
      license: "mit",
      sourceRepo: "tech-interview-handbook",
      sourceCommit: commit,
      lastSynced: new Date("2026-09-25T12:00:00.000Z"),
      attribution: {
        sourceUrl: `https://example.invalid/source/${slug}`,
        party: "Synthetic Publisher",
        notice: "Synthetic test notice.",
        licenseSnapshotHash: null,
        acquisitionMethod: "manual",
        contentHash: null,
        modificationNote: "Created for deterministic testing.",
        section: "directory",
      },
      listMemberships: [],
      status,
      searchText: topicId,
    })
    .returning({ id: schema.questions.id });
  ids[slug] = required(row).id;
  return required(row).id;
}

async function insertCompany(slug: string, status: "approved" | "retired") {
  const [row] = await sql<{ id: string }[]>`
    insert into prepkit_companies
      (slug, name, allows_ai, ai_policy_notes, policy_source_url,
       source_published_at, verified_at, verification_status, status)
    values (${slug}, ${`Synthetic ${slug}`}, 'unknown', 'Ask the recruiter.',
      'https://example.invalid/policy', '2026-09-01', '2026-09-02',
      'unverified', ${status})
    returning id`;
  ids[slug] = required(row).id;
  return required(row).id;
}

const report = (
  scores: Partial<Record<"correctness" | "communication", number>>,
) => {
  const criterion = (score?: number) =>
    score
      ? {
          status: "assessed",
          score,
          evidence: [{ turnId: randomUUID(), excerpt: "synthetic" }],
          tips: ["Keep practicing."],
        }
      : { status: "not_assessed", score: null, evidence: [], tips: [] };
  const value = {
    correctness: criterion(scores.correctness),
    communication: criterion(scores.communication),
    tradeoffs: criterion(),
    ai_fluency: criterion(),
    notAssessed: [] as string[],
  };
  value.notAssessed = (
    ["correctness", "communication", "tradeoffs", "ai_fluency"] as const
  ).filter((key) => value[key].status === "not_assessed");
  return value;
};

async function insertSession(
  userId: string,
  startedAt: string,
  options: {
    mode?: string;
    status?: "active" | "completed" | "abandoned";
    questionId?: string | null;
    report?: ReturnType<typeof report>;
  } = {},
) {
  const status = options.status ?? (options.report ? "completed" : "active");
  const [row] = await sql<{ id: string }[]>`
    insert into prepkit_interview_sessions
      (user_id, request_id, request_hash, mode, persona, language, provider,
       model, status, started_at, ended_at, question_id)
    values (${userId}, ${randomUUID()}, 'hash', ${options.mode ?? "technical"},
      'neutral', 'en', 'openrouter', 'recorded/text', ${status},
      ${startedAt}, ${status === "active" ? null : startedAt},
      ${options.questionId ?? null})
    returning id`;
  const id = required(row).id;
  if (options.report)
    await sql`insert into prepkit_interview_reports (session_id, report)
      values (${id}, ${JSON.stringify(options.report)}::jsonb)`;
  return id;
}

beforeAll(async () => {
  if (!databaseUrl)
    throw new Error(
      "TEST_DATABASE_URL is required for PrepKit question practice integration tests",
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
    insert into prepkit_question_patterns (id, slug, name_key, sort_order, published_at)
    values ('two-pointers', 'two-pointers', 'prepkit.questionPatterns.two-pointers', 10, now())
    on conflict do nothing`;
  await sql`insert into users (id, email, email_verified) values
    (${USER_A}, 'p61-a@example.invalid', true),
    (${USER_B}, 'p61-b@example.invalid', true)`;
  await insertQuestion("arrays-easy", "arrays", "easy");
  await insertQuestion("arrays-hard", "arrays", "hard");
  await insertQuestion("graphs-medium", "graphs", "medium");
  await insertQuestion("behavioral-story", "behavioral", "easy");
  await insertQuestion("design-feed", "system-design", "hard");
  await insertQuestion("policy-guidance", "ai-coding", "easy");
  // Similar titles in other statuses must never surface publicly.
  await insertQuestion(
    "arrays-pending",
    "arrays",
    "easy",
    "pending",
    "Synthetic arrays-easy",
  );
  await insertQuestion(
    "arrays-retired",
    "arrays",
    "easy",
    "retired",
    "Synthetic arrays-easy",
  );
  await insertCompany("evidence-co", "approved");
  await insertCompany("retired-co", "retired");
  await sql`insert into prepkit_company_questions (company_id, question_id, direct_answer, sort_order) values
    (${ids["evidence-co"] as string}, ${ids["arrays-hard"] as string}, 'Asked in the phone screen.', 0),
    (${ids["evidence-co"] as string}, ${ids["arrays-pending"] as string}, 'Pending link.', 1),
    (${ids["retired-co"] as string}, ${ids["graphs-medium"] as string}, 'Retired company link.', 0)`;
}, 60_000);

afterAll(async () => {
  await sql?.end({ timeout: 5 });
});

describe.sequential("PrepKit question catalog and practice history", () => {
  it("adds a nullable question reference that survives question deletion", async () => {
    const migration = readFileSync(
      "drizzle/0027_prepkit_practice_question.sql",
      "utf8",
    );
    expect(migration).toContain('ADD COLUMN "question_id" uuid');
    expect(migration).toContain("ON DELETE set null");
    expect(migration).not.toContain("prepkit_listings");
    const [column] = await sql<{ is_nullable: string }[]>`
      select is_nullable from information_schema.columns
      where table_name = 'prepkit_interview_sessions' and column_name = 'question_id'`;
    expect(column?.is_nullable).toBe("YES");
    const throwaway = await insertQuestion("throwaway", "arrays", "easy");
    const session = await insertSession(USER_B, "2026-09-01T00:00:00.000Z", {
      questionId: throwaway,
    });
    await sql`delete from prepkit_questions where id = ${throwaway}`;
    const [after] = await sql<{ question_id: string | null }[]>`
      select question_id from prepkit_interview_sessions where id = ${session}`;
    expect(after?.question_id).toBeNull();
    await sql`delete from prepkit_interview_sessions where id = ${session}`;
  });

  it("lists approved questions only, with mode, evidence companies and bounded pages", async () => {
    const all = await questionCatalog(db, { page: 1 });
    expect(all.items.map((item) => item.slug)).toEqual([
      "arrays-easy",
      "arrays-hard",
      "behavioral-story",
      "design-feed",
      "graphs-medium",
      "policy-guidance",
    ]);
    expect(all).toMatchObject({ total: 6, page: 1, pageCount: 1 });
    const hard = all.items.find((item) => item.slug === "arrays-hard");
    expect(hard).toMatchObject({
      mode: "technical",
      license: "mit",
      sourceRepo: "tech-interview-handbook",
      sourceCommit: commit,
      lastSynced: "2026-09-25T12:00:00.000Z",
      companies: [{ slug: "evidence-co", name: "Synthetic evidence-co" }],
    });
    expect(hard?.attribution.party).toBe("Synthetic Publisher");
    // A retired company's evidence is not shown.
    expect(
      all.items.find((item) => item.slug === "graphs-medium")?.companies,
    ).toEqual([]);
    expect(
      all.items.find((item) => item.slug === "policy-guidance")?.mode,
    ).toBeNull();

    const paged = await questionCatalog(db, { page: 2, pageSize: 4 });
    expect(paged).toMatchObject({ total: 6, page: 2, pageCount: 2 });
    expect(paged.items.map((item) => item.slug)).toEqual([
      "graphs-medium",
      "policy-guidance",
    ]);
    const beyond = await questionCatalog(db, { page: 9, pageSize: 4 });
    expect(beyond).toMatchObject({ total: 6, items: [] });
  });

  it("filters by mode, company evidence, difficulty and topic", async () => {
    const slugs = async (input: Parameters<typeof questionCatalog>[1]) =>
      (await questionCatalog(db, input)).items.map((item) => item.slug);
    expect(await slugs({ mode: "technical", page: 1 })).toEqual([
      "arrays-easy",
      "arrays-hard",
      "graphs-medium",
    ]);
    expect(await slugs({ mode: "behavioral", page: 1 })).toEqual([
      "behavioral-story",
    ]);
    expect(await slugs({ mode: "system_design", page: 1 })).toEqual([
      "design-feed",
    ]);
    expect(await slugs({ mode: "genai", page: 1 })).toEqual([]);
    // Only approved questions linked to an approved company.
    expect(await slugs({ company: "evidence-co", page: 1 })).toEqual([
      "arrays-hard",
    ]);
    expect(await slugs({ company: "retired-co", page: 1 })).toEqual([]);
    expect(await slugs({ company: "missing-co", page: 1 })).toEqual([]);
    expect(await slugs({ difficulty: "hard", page: 1 })).toEqual([
      "arrays-hard",
      "design-feed",
    ]);
    expect(
      await slugs({ topic: "arrays", difficulty: "easy", page: 1 }),
    ).toEqual(["arrays-easy"]);
    // A topic outside the chosen mode is an honest empty result.
    expect(
      await slugs({ topic: "behavioral", mode: "technical", page: 1 }),
    ).toEqual([]);
  });

  it("searches titles literally and returns the page that holds an around id (P1-5)", async () => {
    const slugs = async (input: Parameters<typeof questionCatalog>[1]) =>
      (await questionCatalog(db, input)).items.map((item) => item.slug);
    expect(await slugs({ query: "ARRAYS", page: 1 })).toEqual([
      "arrays-easy",
      "arrays-hard",
    ]);
    expect(
      await slugs({ mode: "technical", query: "graphs", page: 1 }),
    ).toEqual(["graphs-medium"]);
    // `%` and `_` are literal characters, not wildcards.
    expect(await slugs({ query: "%", page: 1 })).toEqual([]);
    expect(await slugs({ query: "arrays_easy", page: 1 })).toEqual([]);
    const target = (await questionCatalog(db, { page: 1 })).items.find(
      (item) => item.slug === "graphs-medium",
    );
    const around = await questionCatalog(db, {
      page: 1,
      pageSize: 2,
      around: required(target).id,
    });
    expect(around.page).toBe(3);
    expect(around.items.map((item) => item.slug)).toContain("graphs-medium");
    // An id outside the filters keeps the requested page.
    const outside = await questionCatalog(db, {
      mode: "behavioral",
      page: 1,
      pageSize: 2,
      around: required(target).id,
    });
    expect(outside.page).toBe(1);
    const pick = await randomCatalogQuestion(
      db,
      { mode: "technical", query: "graphs" },
      [],
    );
    expect(pick).toMatchObject({
      kind: "question",
      question: { slug: "graphs-medium" },
    });
  });

  it("builds facets from approved rows and approved company evidence only", async () => {
    const facets = await questionCatalogFacets(db);
    expect(facets.total).toBe(6);
    expect(facets.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(facets.companies).toEqual([
      { slug: "evidence-co", name: "Synthetic evidence-co", count: 1 },
    ]);
    expect(facets.topics).toEqual(
      expect.arrayContaining([
        { id: "arrays", count: 2 },
        { id: "ai-coding", count: 1 },
      ]),
    );
    expect(facets.difficulties).toEqual([
      { id: "easy", count: 3 },
      { id: "medium", count: 1 },
      { id: "hard", count: 2 },
    ]);
    expect(facets.modes).toEqual([
      { id: "technical", count: 3 },
      { id: "behavioral", count: 1 },
      { id: "system_design", count: 1 },
      { id: "genai", count: 0 },
    ]);
  });

  it("validates the practice handoff: approved and mapped, otherwise a notice", async () => {
    await expect(practiceQuestion(db, "arrays-easy")).resolves.toEqual({
      status: "ok",
      question: {
        id: ids["arrays-easy"],
        slug: "arrays-easy",
        title: "Synthetic arrays-easy",
        mode: "technical",
      },
    });
    await expect(practiceQuestion(db, "policy-guidance")).resolves.toEqual({
      status: "unmapped",
    });
    for (const slug of ["arrays-pending", "arrays-retired", "no-such-question"])
      await expect(practiceQuestion(db, slug)).resolves.toEqual({
        status: "unavailable",
      });
  });

  it("records the catalog question at session creation and fails closed otherwise", async () => {
    const base = {
      persona: "neutral" as const,
      language: "en" as const,
      companyId: null,
      provider: "openrouter" as const,
      model: "recorded/text",
    };
    const created = await createInterview(USER_A, {
      ...base,
      requestId: randomUUID(),
      mode: "technical",
      questionId: ids["arrays-easy"],
    });
    expect(created.session.questionId).toBe(ids["arrays-easy"]);
    for (const [questionId, mode] of [
      [ids["arrays-pending"], "technical"],
      [ids["arrays-retired"], "technical"],
      [ids["policy-guidance"], "technical"],
      [ids["arrays-hard"], "behavioral"],
      [randomUUID(), "technical"],
    ] as const)
      await expect(
        createInterview(USER_A, {
          ...base,
          requestId: randomUUID(),
          mode,
          questionId,
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const plain = await createInterview(USER_A, {
      ...base,
      requestId: randomUUID(),
      mode: "behavioral",
    });
    expect(plain.session.questionId).toBeNull();
    await sql`delete from prepkit_interview_sessions where user_id = ${USER_A}`;
  });

  it("picks a random approved question that respects filters and the last 40 catalog questions", async () => {
    const technical = new Set(["arrays-easy", "arrays-hard", "graphs-medium"]);
    for (let run = 0; run < 12; run += 1) {
      const pick = await randomCatalogQuestion(db, { mode: "technical" }, []);
      expect(pick.kind).toBe("question");
      if (pick.kind === "question")
        expect(technical.has(pick.question.slug)).toBe(true);
    }
    const excluded = [ids["arrays-easy"], ids["graphs-medium"]] as string[];
    for (let run = 0; run < 6; run += 1) {
      const pick = await randomCatalogQuestion(
        db,
        { mode: "technical" },
        excluded,
      );
      expect(pick).toMatchObject({
        kind: "question",
        question: { slug: "arrays-hard" },
      });
    }
    await expect(
      randomCatalogQuestion(db, { mode: "technical" }, [
        ...excluded,
        ids["arrays-hard"] as string,
      ]),
    ).resolves.toEqual({ kind: "exhausted", total: 3 });
    await expect(
      randomCatalogQuestion(db, { mode: "genai" }, []),
    ).resolves.toEqual({ kind: "empty" });
    await expect(
      randomCatalogQuestion(db, { company: "retired-co" }, []),
    ).resolves.toEqual({ kind: "empty" });

    // History: newest 40 sessions that named a catalog question, per member.
    for (let index = 0; index < 41; index += 1)
      await insertSession(
        USER_A,
        new Date(Date.UTC(2026, 8, 1, 0, index)).toISOString(),
        {
          questionId:
            index === 0
              ? (ids["behavioral-story"] as string)
              : (ids["arrays-easy"] as string),
        },
      );
    await insertSession(USER_A, "2026-09-02T00:00:00.000Z", {
      questionId: null,
    });
    await insertSession(USER_B, "2026-09-03T00:00:00.000Z", {
      questionId: ids["design-feed"] as string,
    });
    const recent = await recentPracticeQuestionIds(USER_A, db);
    expect(recent).toHaveLength(40);
    expect(new Set(recent)).toEqual(new Set([ids["arrays-easy"]]));
    expect(await recentPracticeQuestionIds(USER_B, db)).toEqual([
      ids["design-feed"],
    ]);
    await sql`delete from prepkit_interview_sessions`;
  });

  it("pages owned history by (startedAt, id) without gaps, duplicates or foreign rows", async () => {
    const same = "2026-09-10T10:00:00.123456Z";
    const owned: string[] = [];
    for (let index = 0; index < 7; index += 1)
      owned.push(
        await insertSession(
          USER_A,
          index < 4 ? same : `2026-09-0${index}T08:00:00.000Z`,
          {
            report: report({ correctness: 3 }),
            questionId: index === 0 ? (ids["arrays-easy"] as string) : null,
          },
        ),
      );
    const foreign = await insertSession(USER_B, "2026-09-11T00:00:00.000Z");
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let pageIndex = 0; pageIndex < 5; pageIndex += 1) {
      const page = await interviewHistory(db, USER_A, { cursor, limit: 3 });
      seen.push(...page.items.map((item) => item.id));
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    expect(seen).toHaveLength(7);
    expect(new Set(seen)).toEqual(new Set(owned));
    expect(seen).not.toContain(foreign);
    const first = await interviewHistory(db, USER_A, { limit: 50 });
    expect(first.nextCursor).toBeNull();
    expect(first.items[0]?.startedAt).toBe("2026-09-10T10:00:00.123Z");
    const withQuestion = first.items.find((item) => item.id === owned[0]);
    expect(withQuestion?.question).toEqual({
      slug: "arrays-easy",
      title: "Synthetic arrays-easy",
    });
    // A cursor naming another member's session only positions the page; it
    // never returns that member's rows.
    const crafted = Buffer.from(
      JSON.stringify(["2026-09-12T00:00:00.000000Z", foreign]),
    ).toString("base64url");
    const crafty = await interviewHistory(db, USER_B, {
      cursor: crafted,
      limit: 50,
    });
    expect(crafty.items.map((item) => item.id)).toEqual([foreign]);
    for (const bad of ["not-a-cursor", "W10", "x".repeat(300)])
      await expect(
        interviewHistory(db, USER_A, { cursor: bad, limit: 3 }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    // Deleting another member's session is idempotent and changes nothing.
    await expect(deleteInterview(USER_A, foreign, db)).resolves.toEqual({
      deleted: true,
    });
    expect(
      (await interviewHistory(db, USER_B, { limit: 10 })).items,
    ).toHaveLength(1);
    await sql`delete from prepkit_interview_sessions`;
  });

  it("builds trends from accepted reports only, grouped by mode and rubric version", async () => {
    await expect(interviewTrends(db, USER_A)).resolves.toEqual([]);
    await insertSession(USER_A, "2026-09-01T00:00:00.000Z", {
      report: report({ correctness: 2, communication: 3 }),
    });
    await insertSession(USER_A, "2026-09-02T00:00:00.000Z", {
      report: report({ correctness: 3 }),
    });
    await insertSession(USER_A, "2026-09-03T00:00:00.000Z", {
      mode: "behavioral",
      report: report({ communication: 4 }),
    });
    // No report (in progress or abandoned): not part of any trend.
    await insertSession(USER_A, "2026-09-04T00:00:00.000Z");
    await insertSession(USER_A, "2026-09-05T00:00:00.000Z", {
      status: "abandoned",
    });
    await insertSession(USER_B, "2026-09-06T00:00:00.000Z", {
      report: report({ correctness: 1 }),
    });
    const groups = await interviewTrends(db, USER_A);
    expect(groups.map((group) => [group.mode, group.rubricVersion])).toEqual([
      ["technical", 1],
      ["behavioral", 1],
    ]);
    const technical = required(groups[0]);
    expect(technical.points.map((point) => point.scores)).toEqual([
      {
        correctness: 2,
        communication: 3,
        tradeoffs: null,
        ai_fluency: null,
      },
      {
        correctness: 3,
        communication: null,
        tradeoffs: null,
        ai_fluency: null,
      },
    ]);
    expect(technical.points[0]?.date).toBe("2026-09-01T00:00:00.000Z");
    expect(required(groups[1]).points).toHaveLength(1);
    await sql`delete from prepkit_interview_sessions`;
  });
});
