// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  cache: (fn: unknown) => fn,
}));

import type { OriginalQuestion } from "@/lib/prepkit/original-questions";
import { locales } from "@/lib/seo/site";
import * as schema from "@/server/db/schema";
import { applyTestSchema } from "@/test/db-schema";
import { fixtureQuestion } from "@/test/fixtures/original-questions";
import { directoryPageGuard } from "../../../scripts/prepkit-seed/directory-pages";
import {
  ORIGINAL_QUESTION_ACTOR,
  importOriginalQuestions,
} from "../../../scripts/prepkit-seed/original-questions";
import { readDirectoryPage } from "./directory-pages";
import {
  originalQuestionBySlug,
  originalQuestionFacets,
  originalQuestionList,
  originalQuestionsBySlugs,
  relatedOriginalQuestions,
} from "./original-questions";
import { seoOriginalQuestions } from "./seo-discovery";

const databaseUrl = process.env.TEST_DATABASE_URL;
const prefix = "oq-int";
let sql: ReturnType<typeof postgres>;
let database: ReturnType<typeof drizzle<typeof schema>>;
const dirs: string[] = [];

/** Eight tree questions, three Go questions and one graph question. */
function batch(): OriginalQuestion[] {
  return [
    ...Array.from({ length: 8 }, (_, index) =>
      fixtureQuestion(`${prefix}-tree-${index}`, {
        difficulty: (["easy", "medium", "hard"] as const)[index % 3],
        kind: index % 2 ? "coding" : "concept",
      }),
    ),
    ...Array.from({ length: 3 }, (_, index) =>
      fixtureQuestion(`${prefix}-go-${index}`, {
        kind: "language",
        topicId: "concurrency",
        patternId: null,
        languageId: "go",
        snippet: { language: "go", code: "package main\n\nfunc main() {}\n" },
      }),
    ),
    fixtureQuestion(`${prefix}-graph-0`, {
      topicId: "graphs",
      patternId: "graphs",
    }),
  ];
}
function writeBatch(questions: unknown[], name = "batch.json") {
  const dir = mkdtempSync(path.join(tmpdir(), "pk-oq-db-"));
  dirs.push(dir);
  writeFileSync(
    path.join(dir, name),
    JSON.stringify({ version: 1, batch: "oq-int", questions }),
  );
  return dir;
}
const now = new Date("2026-12-10T00:00:00.000Z");
const later = new Date("2026-12-10T01:00:00.000Z");

async function auditCount() {
  const [row] = await sql<{ count: number }[]>`
    select count(*)::int as count from prepkit_editorial_audit_events
    where aggregate = 'original_question' and actor_user_id = ${ORIGINAL_QUESTION_ACTOR}`;
  return row?.count ?? 0;
}

async function seedListings() {
  for (let index = 0; index < 3; index += 1) {
    const slug = `${prefix}-listing-${index}`;
    const [row] = await sql<{ id: string }[]>`
      insert into prepkit_listings
        (slug, title, description, url, type, difficulty, price_model,
         featured, sponsored, disclosure, status,
         source_repo, license, content_mode, attribution, taxonomy_text)
      values
        (${slug}, ${`OQ synthetic resource ${index}`},
         'Synthetic local-only resource description.',
         ${`https://fixture.example/oq/${index}`},
         'resource', 'medium', 'free', false, false, null, 'pending',
         'tech-interview-handbook', 'mit', 'original',
         ${JSON.stringify({
           party: `OQ party ${index}`,
           sourceUrl: `https://fixture.example/oq/${index}`,
           notice: "Synthetic test fixture; no external content.",
           acquisitionMethod: "manual",
           modificationNote: "Created solely for automated tests.",
           licenseSnapshotHash: null,
           contentHash: null,
           section: "directory",
         })}::jsonb,
         'oq deterministic')
      returning id`;
    if (!row) throw new Error("listing seed failed");
    await sql`insert into prepkit_listing_tags (listing_id, topic_id)
      values (${row.id}, 'trees') on conflict do nothing`;
    await sql`update prepkit_listings set status = 'approved' where id = ${row.id}`;
  }
}

function topicEditorial(slugs: string[], answerSeed: string) {
  return {
    copies: Object.fromEntries(
      locales.map((locale) => [
        locale,
        {
          title: `OQ topic page ${locale}`,
          description: `A deterministic ${locale} description for the original question topic page fixture.`,
          answer: `The ${answerSeed} reviewed answer for the original question topic fixture is long enough to satisfy the contract.`,
          sections: [
            {
              heading: "Section",
              body: "A deterministic section body long enough for the directory editorial contract to accept it here.",
            },
          ],
          faqs: [
            {
              question: "First?",
              answer: "A deterministic first answer here.",
            },
            {
              question: "Second?",
              answer: "A deterministic second answer here.",
            },
          ],
        },
      ]),
    ),
    listingSlugs: [0, 1, 2].map((index) => `${prefix}-listing-${index}`),
    questionSlugs: [],
    originalQuestionSlugs: slugs,
    roadmapSlug: null,
    companySlug: null,
    criteria:
      "A deterministic editor checked the selection, the guard thresholds and the locale copy for this integration test.",
    reviewedAt: "2026-12-09T00:00:00.000Z",
    related: [],
  };
}

beforeAll(async () => {
  if (!databaseUrl)
    throw new Error(
      "TEST_DATABASE_URL is required for original question integration tests",
    );
  sql = postgres(databaseUrl, { max: 8, prepare: false, onnotice: () => {} });
  await applyTestSchema(sql);
  execFileSync(process.execPath, ["scripts/seed-prepkit-registries.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
  database = drizzle(sql, { schema });
  await seedListings();
}, 60_000);

afterAll(async () => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
  await sql?.end({ timeout: 5 });
});

describe.sequential("PrepKit original question aggregate", () => {
  it("seeds every contract pattern with the registries alone", async () => {
    const rows = await sql<{ id: string }[]>`
      select id from prepkit_question_patterns
      where id in ('arrays','binary-search','dynamic-programming','graphs',
                   'sliding-window','system-design','trees','two-pointers')`;
    expect(rows).toHaveLength(8);
  });

  it("aborts before any write on an invalid file", async () => {
    const bad = fixtureQuestion(`${prefix}-bad`, {
      kind: "language",
      languageId: null,
    });
    const dir = writeBatch([...batch(), bad]);
    await expect(
      importOriginalQuestions(database, { dryRun: false, dir, now }),
    ).rejects.toThrow(/^original-questions-invalid/);
    await expect(
      importOriginalQuestions(database, {
        dryRun: false,
        dir: path.join(tmpdir(), "pk-oq-missing-dir"),
        now,
      }),
    ).rejects.toThrow(/no original question files/);
    const [row] = await sql<{ count: number }[]>`
      select count(*)::int as count from prepkit_original_questions`;
    expect(row?.count).toBe(0);
    expect(await auditCount()).toBe(0);
  });

  it("rolls a dry run back and reports the projected digest", async () => {
    const report = await importOriginalQuestions(database, {
      dryRun: true,
      dir: writeBatch(batch()),
      now,
    });
    expect(report).toMatchObject({ dryRun: true, approved: 12, retired: 0 });
    expect(report.before.approved).toBe(0);
    expect(report.after.approved).toBe(12);
    const [row] = await sql<{ count: number }[]>`
      select count(*)::int as count from prepkit_original_questions`;
    expect(row?.count).toBe(0);
    expect(await auditCount()).toBe(0);
  });

  it("approves every question with one audit row each, then replays as a no-op", async () => {
    const dir = writeBatch(batch());
    const first = await importOriginalQuestions(database, {
      dryRun: false,
      dir,
      now,
    });
    expect(first).toMatchObject({ approved: 12, unchanged: 0 });
    expect(await auditCount()).toBe(12);
    const rows = await sql<
      { status: string; license: string; version: number; updated: string }[]
    >`select status, license, version, updated_at::text as updated
      from prepkit_original_questions order by slug`;
    expect(new Set(rows.map((row) => row.status))).toEqual(
      new Set(["approved"]),
    );
    expect(new Set(rows.map((row) => row.license))).toEqual(
      new Set(["prepkit-original"]),
    );

    const replay = await importOriginalQuestions(database, {
      dryRun: false,
      dir,
      now: later,
    });
    expect(replay).toMatchObject({
      approved: 0,
      revised: 0,
      retired: 0,
      unchanged: 12,
    });
    expect(replay.after).toEqual(first.after);
    expect(replay.before).toEqual(first.after);
    expect(await auditCount()).toBe(12);
    const after = await sql<{ updated: string }[]>`
      select updated_at::text as updated from prepkit_original_questions order by slug`;
    expect(after.map((row) => row.updated)).toEqual(
      rows.map((row) => row.updated),
    );
  });

  it("revises a changed question and retires a removed one without deleting it", async () => {
    const questions = batch();
    const changed = questions.map((question) =>
      question.slug === `${prefix}-tree-0`
        ? {
            ...question,
            copies: {
              ...question.copies,
              en: {
                ...(question.copies.en as OriginalQuestion["copies"][string]),
                title: "Revised fixture tree question en",
              },
            },
          }
        : question,
    );
    const report = await importOriginalQuestions(database, {
      dryRun: false,
      dir: writeBatch(
        changed.filter((question) => question.slug !== `${prefix}-graph-0`),
      ),
      now: later,
    });
    expect(report).toMatchObject({ revised: 1, retired: 1, unchanged: 10 });
    expect(await auditCount()).toBe(14);
    const [revised] = await sql<{ version: number }[]>`
      select version from prepkit_original_questions where slug = ${`${prefix}-tree-0`}`;
    expect(revised?.version).toBe(2);
    const [retired] = await sql<{ status: string }[]>`
      select status from prepkit_original_questions where slug = ${`${prefix}-graph-0`}`;
    expect(retired?.status).toBe("retired");
    expect(
      await originalQuestionBySlug(database, `${prefix}-graph-0`),
    ).toBeNull();

    // Restoring the same content approves it again under a new audit row.
    const restored = await importOriginalQuestions(database, {
      dryRun: false,
      dir: writeBatch(changed),
      now: new Date("2026-12-10T02:00:00.000Z"),
    });
    expect(restored).toMatchObject({ restored: 1, unchanged: 11 });
    expect(await auditCount()).toBe(15);
  });

  it("reads approved questions only, with filters, facets and related items", async () => {
    await sql`update prepkit_original_questions set status = 'pending'
      where slug = ${`${prefix}-tree-7`}`;
    const detail = await originalQuestionBySlug(database, `${prefix}-go-0`);
    expect(detail).toMatchObject({
      slug: `${prefix}-go-0`,
      kind: "language",
      languageId: "go",
      license: "prepkit-original",
    });
    expect(detail?.snippet?.code).toContain("package main");
    expect(
      await originalQuestionBySlug(database, `${prefix}-tree-7`),
    ).toBeNull();
    expect(await originalQuestionBySlug(database, "../etc")).toBeNull();

    const list = await originalQuestionList(database, {
      topic: "trees",
      pageSize: 4,
      page: 2,
    });
    expect(list).toMatchObject({ total: 7, page: 2, pageCount: 2 });
    expect(list.items).toHaveLength(3);
    expect(list.items[0]?.titles.ja).toMatch(/ ja$/);
    expect(
      (await originalQuestionList(database, { language: "go" })).total,
    ).toBe(3);
    expect(
      (await originalQuestionList(database, { kind: "coding", topic: "trees" }))
        .total,
    ).toBe(3);

    const facets = await originalQuestionFacets(database);
    expect(facets.total).toBe(11);
    expect(facets.languages).toEqual([{ id: "go", count: 3 }]);
    expect(facets.topics).toEqual([
      { id: "concurrency", count: 3 },
      { id: "graphs", count: 1 },
      { id: "trees", count: 7 },
    ]);

    const related = await relatedOriginalQuestions(database, {
      slug: `${prefix}-go-0`,
      topicId: "concurrency",
      languageId: "go",
    });
    expect(related.map((item) => item.slug)).toEqual([
      `${prefix}-go-1`,
      `${prefix}-go-2`,
    ]);
    expect(
      (
        await originalQuestionsBySlugs(database, [
          `${prefix}-tree-7`,
          `${prefix}-tree-1`,
          "missing",
        ])
      ).map((item) => item.slug),
    ).toEqual([`${prefix}-tree-1`]);
    await sql`update prepkit_original_questions set status = 'approved'
      where slug = ${`${prefix}-tree-7`}`;
  });

  it("hands an approved original question to practice in the reader's language (prompt 64 P1-1)", async () => {
    const { practiceQuestion } = await import("./company-questions");
    const detail = await originalQuestionBySlug(database, `${prefix}-go-0`);
    await expect(
      practiceQuestion(database, `${prefix}-go-0`, "ja"),
    ).resolves.toEqual({
      status: "ok",
      question: {
        id: detail?.id,
        slug: `${prefix}-go-0`,
        title: detail?.copies.ja?.title,
        mode: "technical",
        origin: "original",
      },
    });
    // Pending or unknown originals are not offered.
    await sql`update prepkit_original_questions set status = 'pending'
      where slug = ${`${prefix}-tree-7`}`;
    await expect(
      practiceQuestion(database, `${prefix}-tree-7`, "en"),
    ).resolves.toEqual({ status: "unavailable" });
    await sql`update prepkit_original_questions set status = 'approved'
      where slug = ${`${prefix}-tree-7`}`;
  });

  it("lists approved questions in discovery with a truthful lastmod", async () => {
    const entries = await seoOriginalQuestions();
    expect(entries[0]).toMatchObject({
      path: "/questions/practice",
      family: "pages",
    });
    const detail = entries.find(
      (entry) => entry.path === `/questions/practice/${prefix}-tree-0`,
    );
    expect(detail).toMatchObject({ family: "questions" });
    expect(detail?.updatedAt).toBe(later.toISOString());
    expect(detail?.titles?.en).toBe("Revised fixture tree question en");
    // Prompt 68: the flashcards bare page joins the questions family.
    expect(entries[1]).toMatchObject({
      path: "/questions/practice/flashcards",
      family: "questions",
      updatedAt: entries[0]?.updatedAt,
    });
    expect(entries).toHaveLength(14);
  });

  it("counts selected originals toward a topic page guard, and only matching ones", async () => {
    const trees = Array.from({ length: 8 }, (_, i) => `${prefix}-tree-${i}`);
    await sql`insert into prepkit_directory_pages (family, slug, status, editorial)
      values ('topic', 'trees', 'approved',
        ${JSON.stringify(topicEditorial(trees, "trees"))}::jsonb)`;
    const page = await readDirectoryPage("topic", "trees");
    expect(page?.questions).toEqual([]);
    expect(page?.originalQuestions.map((item) => item.slug).sort()).toEqual(
      [...trees].sort(),
    );

    // Seven matching plus Go questions on another topic do not reach eight.
    await sql`update prepkit_directory_pages set editorial = ${JSON.stringify(
      topicEditorial(
        [...trees.slice(0, 7), `${prefix}-go-0`, `${prefix}-go-1`],
        "trees",
      ),
    )}::jsonb where family = 'topic' and slug = 'trees'`;
    expect(await readDirectoryPage("topic", "trees")).toBeNull();
    const guard = await directoryPageGuard(
      database,
      "topic",
      topicEditorial([...trees.slice(0, 7), `${prefix}-go-0`], "trees"),
      "trees",
    );
    expect(guard.failures).toEqual(["questions"]);
    expect(guard.missing).toEqual([`original-question-facet:${prefix}-go-0`]);
  });

  it("never lets originals count on a company page", async () => {
    const editorial = {
      ...topicEditorial(
        Array.from({ length: 8 }, (_, i) => `${prefix}-tree-${i}`),
        "company",
      ),
    };
    const guard = await directoryPageGuard(
      database,
      "company",
      editorial,
      "acme",
    );
    expect(guard.missing).toContain("original-question-family:company");
    expect(guard.failures).toContain("questions");
  });
});
