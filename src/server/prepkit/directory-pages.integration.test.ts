// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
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

import BestPage from "@/app/[locale]/(prepkit)/(directory)/best/[slug]/page";
import type { DirectoryFamily } from "@/lib/prepkit/directory-pages";
import { locales } from "@/lib/seo/site";
import * as schema from "@/server/db/schema";
import { createCaller } from "@/server/trpc/root";
import { makeCtx } from "@/server/trpc/routers/test-helpers";
import { applyTestSchema } from "@/test/db-schema";
import {
  DIRECTORY_PAGE_ACTOR,
  editorialHash,
  importDirectoryPages,
} from "../../../scripts/prepkit-seed/directory-pages";
import type { Context } from "../trpc/context";
import {
  directoryIndex,
  guardDirectoryRequest,
  readDirectoryPage,
} from "./directory-pages";

const databaseUrl = process.env.TEST_DATABASE_URL;
const commit = "3".repeat(40);
const prefix = "p32-directory";
const roadmapOutcomeLocales = {
  es: "Explica el resultado revisado de esta etapa.",
  fr: "Explique le résultat validé de cette étape.",
  de: "Erkläre das geprüfte Lernziel dieses Schritts.",
  ar: "اشرح نتيجة التعلم التي تمت مراجعتها لهذه الخطوة.",
  ru: "Объясните проверенную учебную цель этого шага.",
  zh: "说明这个步骤经过审核的学习目标。",
  ja: "この手順で確認済みの学習目標を説明する。",
};
let sql: ReturnType<typeof postgres>;
let database: ReturnType<typeof drizzle<typeof schema>>;
let clock: ReturnType<typeof vi.spyOn>;

const attribution = (party: string, path: string) => ({
  party,
  sourceUrl: `https://fixture.example/${path}`,
  notice: "Synthetic test fixture; no external content.",
  acquisitionMethod: "manual",
  modificationNote: "Created solely for prompt 32 automated tests.",
  licenseSnapshotHash: null,
  contentHash: null,
  section: "directory",
});

const importedListingSlugs = Array.from(
  { length: 8 },
  (_, index) => `${prefix}-listing-${index}`,
);

function importManifest(
  slug: string,
  options: {
    listingSlugs?: string[];
    answerRevision?: string;
    family?: DirectoryFamily;
    roadmapSlug?: string | null;
  } = {},
) {
  const answerRevision = options.answerRevision ?? "first";
  const family = options.family ?? "best";
  const copies = Object.fromEntries(
    locales.map((locale) => [
      locale,
      {
        title: `P15 ${slug} ${locale}`,
        // Unique per page: the SEO crawl refuses duplicate descriptions.
        description: `A deterministic ${locale} description for the ${slug} prompt 15 import fixture.`,
        answer: `The ${answerRevision} reviewed answer for ${slug} is deliberately long enough to prove audited approval without using external or member content.`,
        sections: [
          {
            heading: `P15 ${locale} section`,
            body: "This deterministic section is long enough for the editorial contract and contains only synthetic test evidence.",
          },
        ],
        faqs: [
          {
            question: "Does this fixture use external content?",
            answer: "No. It uses only deterministic synthetic records.",
          },
          {
            question: "Does approval write an audit event?",
            answer: "Yes. The audited import path records the decision.",
          },
        ],
      },
    ]),
  );
  return {
    version: 1 as const,
    reviewedBy: "Prompt 15 automated QA",
    pages: [
      {
        family,
        slug,
        candidateId: `${family}-${slug}`,
        editorial: {
          copies,
          listingSlugs: options.listingSlugs ?? importedListingSlugs,
          questionSlugs: [],
          roadmapSlug: options.roadmapSlug ?? null,
          companySlug: null,
          criteria:
            "A deterministic editor checked the source records, guard thresholds, locale copy, and publication evidence before this test approval.",
          reviewedAt: "2026-09-26T12:00:00.000Z",
          related: [],
        },
      },
    ],
  };
}

async function seedDirectory() {
  execFileSync(process.execPath, ["scripts/seed-prepkit-registries.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
  await sql`
    insert into prepkit_question_patterns (id, slug, name_key, sort_order, published_at)
    values ('arrays', 'arrays', 'prepkit.registries.topics.arrays', 3200, now())
    on conflict (id) do nothing
  `;

  for (let index = 0; index < 8; index += 1) {
    const slug = `${prefix}-listing-${index}`;
    const type = ["book", "course", "tool"][index % 3] ?? "resource";
    const [row] = await sql<{ id: string }[]>`
      insert into prepkit_listings
        (slug, title, description, url, type, difficulty, price_model,
         featured, sponsored, disclosure, status,
         source_repo, license, content_mode, attribution, taxonomy_text, updated_at)
      values
        (${slug}, ${`P32 synthetic resource ${index}`},
         'Synthetic local-only resource description.',
         ${`https://fixture.example/resources/${index}`},
         ${type}, 'medium', 'free',
         ${index === 0}, ${index === 0}, ${index === 0 ? "Synthetic paid placement for disclosure testing." : null},
         'pending', 'tech-interview-handbook', 'mit', 'original',
         ${JSON.stringify(attribution(`P32 party ${index % 3}`, `resources/${index}`))}::jsonb,
         'p32 deterministic', ${`2026-09-26T1${index}:00:00.000Z`}::timestamptz)
      on conflict (slug) do update set updated_at = excluded.updated_at
      returning id
    `;
    if (!row) throw new Error("P32 listing seed failed");
    await sql`
      insert into prepkit_listing_categories (listing_id, category_id)
      values (${row.id}, 'algorithms') on conflict do nothing
    `;
    await sql`
      insert into prepkit_listing_tags (listing_id, topic_id)
      values (${row.id}, 'arrays') on conflict do nothing
    `;
    await sql`
      update prepkit_listings set status = 'approved' where id = ${row.id}
    `;
  }

  for (const fixture of [
    {
      slug: `${prefix}-share-alike`,
      title: "P34 share-alike study plan",
      description:
        "Synthetic CC BY-SA description rendered only in its labeled section.",
      url: "https://fixture.example/share-alike",
      sourceRepo: "coding-interview-university",
      sourceCommit: commit,
      license: "cc-by-sa-4.0",
      lastSynced: "2026-09-26T12:00:00.000Z",
      contentMode: "derived",
      attribution: {
        ...attribution("P34 share-alike author", "share-alike"),
        acquisitionMethod: "git",
        section: "share-alike",
        contentHash: "a".repeat(64),
        licenseSnapshotHash: "b".repeat(64),
      },
    },
    {
      slug: `${prefix}-link-only`,
      title: "P34 link-only roadmap reference",
      description: "P34 LINK-ONLY DESCRIPTION MUST NOT RENDER",
      url: "https://roadmap.sh/backend",
      sourceRepo: "developer-roadmap",
      sourceCommit: null,
      license: "non-redistributable",
      lastSynced: null,
      contentMode: "original",
      attribution: attribution("roadmap.sh", "link-only"),
    },
  ]) {
    const [row] = await sql<{ id: string }[]>`
      insert into prepkit_listings
        (slug, title, description, url, type, difficulty, price_model, status,
         source_repo, source_commit, license, last_synced, content_mode,
         attribution, taxonomy_text, updated_at)
      values
        (${fixture.slug}, ${fixture.title}, ${fixture.description}, ${fixture.url},
         'resource', 'medium', 'free', 'pending', ${fixture.sourceRepo},
         ${fixture.sourceCommit}, ${fixture.license},
         ${fixture.lastSynced}::timestamptz, ${fixture.contentMode},
         ${JSON.stringify(fixture.attribution)}::jsonb, 'p34 deterministic',
         '2026-09-26T12:00:00.000Z'::timestamptz)
      on conflict (slug) do update set updated_at = excluded.updated_at
      returning id
    `;
    if (!row) throw new Error("P34 rights fixture seed failed");
    await sql`update prepkit_listings set status='approved' where id=${row.id}`;
  }

  const questionIds: string[] = [];
  for (let index = 0; index < 8; index += 1) {
    const slug = `${prefix}-question-${index}`;
    const [row] = await sql<{ id: string }[]>`
      insert into prepkit_questions
        (slug, title, body, topic_id, pattern_id, difficulty, external_url,
         source, license, source_repo, source_commit, last_synced, attribution,
         status, search_text, updated_at)
      values
        (${slug}, ${`P32 synthetic question ${index}`},
         'This source body must never appear on a public directory page.',
         'arrays', 'arrays', 'easy',
         ${`https://fixture.example/questions/${index}`}, 'P32 fixture', 'mit',
         'tech-interview-handbook', ${commit}, '2026-09-26T12:00:00.000Z'::timestamptz,
         ${JSON.stringify(attribution("P32 question author", `questions/${index}`))}::jsonb,
         'approved', 'p32 deterministic', '2026-09-26T12:00:00.000Z'::timestamptz)
      on conflict (slug) do update set updated_at = excluded.updated_at
      returning id
    `;
    if (!row) throw new Error("P32 question seed failed");
    questionIds.push(row.id);
  }

  const [company] = await sql<{ id: string }[]>`
    insert into prepkit_companies
      (slug, name, interview_process, allows_ai, ai_policy_notes,
       policy_source_url, policy_evidence, source_published_at, verified_at,
       verification_status, policy_stale_days, status, search_text, updated_at)
    values
      (${`${prefix}-company`}, 'P32 Synthetic Company',
       ${JSON.stringify([{ name: "Synthetic technical round", format: "Remote", durationMinutes: 45, allowsAI: "unknown", notes: "Confirm current instructions." }])}::jsonb,
       'unknown', 'No verified permission is asserted by this fixture.',
       'https://fixture.example/company-policy', ${JSON.stringify([])}::jsonb,
       '2026-09-01T00:00:00.000Z'::timestamptz, '2026-08-01T00:00:00.000Z'::timestamptz,
       'verified', 1, 'approved', 'p32 deterministic', '2026-09-26T12:00:00.000Z'::timestamptz)
    on conflict (slug) do update set updated_at = excluded.updated_at
    returning id
  `;
  if (!company) throw new Error("P32 company seed failed");
  for (const [index, questionId] of questionIds.entries()) {
    await sql`
      insert into prepkit_company_questions (company_id, question_id, direct_answer, sort_order)
      values (${company.id}, ${questionId}, 'Open the attributed external question.', ${index})
      on conflict (company_id, question_id) do nothing
    `;
  }

  const [roadmap] = await sql<{ id: string }[]>`
    insert into prepkit_roadmaps
      (slug, title, description, role_id, origin, attribution, status, updated_at)
    values
      (${`${prefix}-roadmap`}, 'P32 synthetic roadmap',
       'A deterministic original roadmap used only by automated tests.',
       'backend-engineer', 'original', ${JSON.stringify(attribution("P32 roadmap editor", "roadmap"))}::jsonb,
       'pending', '2026-09-26T12:00:00.000Z'::timestamptz)
    on conflict (slug) do update set updated_at = excluded.updated_at
    returning id
  `;
  if (!roadmap) throw new Error("P32 roadmap seed failed");
  await sql`delete from prepkit_roadmap_nodes where roadmap_id = ${roadmap.id}`;
  const [root] = await sql<{ id: string }[]>`
    insert into prepkit_roadmap_nodes
      (roadmap_id, title, position, direct_answer, learning_outcome,
       learning_outcome_locales, effort_hours)
    values (${roadmap.id}, 'P32 root', 0, 'Start with the deterministic root.',
      'Explain the reviewed root learning outcome.',
      ${JSON.stringify(roadmapOutcomeLocales)}::jsonb, 2)
    returning id
  `;
  if (!root) throw new Error("P32 roadmap root seed failed");
  for (let index = 1; index < 30; index += 1) {
    await sql`
      insert into prepkit_roadmap_nodes
        (roadmap_id, title, parent_id, position, direct_answer,
         learning_outcome, learning_outcome_locales, effort_hours)
      values (${roadmap.id}, ${`P32 child ${index}`}, ${root.id}, ${index},
              ${`Practice deterministic child ${index}.`},
              ${`Explain reviewed child outcome ${index}.`},
              ${JSON.stringify(roadmapOutcomeLocales)}::jsonb, 1)
    `;
  }
  await sql`
    update prepkit_roadmaps set status = 'approved' where id = ${roadmap.id}
  `;

  const listingSlugs = Array.from(
    { length: 8 },
    (_, index) => `${prefix}-listing-${index}`,
  );
  const questionSlugs = Array.from(
    { length: 8 },
    (_, index) => `${prefix}-question-${index}`,
  );
  for (const [position, family] of [
    "best",
    "role",
    "topic",
    "company",
    "language",
  ].entries()) {
    const slug = `${prefix}-${family}`;
    const copies = Object.fromEntries(
      locales.map((locale) => [
        locale,
        {
          title: `P32 ${family} guide ${locale}`,
          description: `A deterministic ${family} directory description for ${locale} integration coverage.`,
          answer: `P32 ${family} answer ${position}: build a focused plan and verify every step with deterministic evidence.`,
          sections: [
            {
              heading: `P32 ${family} plan`,
              body: "This deterministic section is deliberately long enough to pass the editorial publication threshold.",
            },
          ],
          faqs: [
            {
              question: `How does the ${family} fixture work?`,
              answer:
                "It uses isolated synthetic records and a fixed UTC clock.",
            },
            {
              question: `Is the ${family} fixture real content?`,
              answer: "No, it contains no scraped or member-provided material.",
            },
          ],
        },
      ]),
    );
    const editorial = {
      copies,
      listingSlugs,
      questionSlugs,
      roadmapSlug: family === "role" ? `${prefix}-roadmap` : null,
      companySlug: family === "company" ? `${prefix}-company` : null,
      criteria:
        "A deterministic editor verified thresholds, provenance, attribution, uniqueness, and source safety for this synthetic page.",
      reviewedAt: "2026-09-26T12:00:00.000Z",
      related: [],
    };
    await sql`
      insert into prepkit_directory_pages (family, slug, status, editorial, updated_at)
      values (${family}, ${slug}, 'approved', ${JSON.stringify(editorial)}::jsonb, '2026-09-26T12:00:00.000Z'::timestamptz)
      on conflict (family, slug) do update
        set status = excluded.status, editorial = excluded.editorial,
            updated_at = excluded.updated_at
    `;
  }

  const thinCopies = Object.fromEntries(
    locales.map((locale) => [
      locale,
      {
        title: `P32 guarded page ${locale}`,
        description:
          "A deterministic thin page that must remain excluded from discovery.",
        answer:
          "This intentionally thin page is rejected because one resource cannot satisfy the publication threshold.",
        sections: [
          {
            heading: "Guarded",
            body: "This deterministic guarded section remains long enough for schema validation but not entity diversity.",
          },
        ],
        faqs: [
          {
            question: "Should this publish?",
            answer: "No, the threshold guard must reject it.",
          },
          {
            question: "Should it enter sitemap?",
            answer: "No, discovery uses the identical guard.",
          },
        ],
      },
    ]),
  );
  await sql`
    insert into prepkit_directory_pages (family, slug, status, editorial)
    values ('best', ${`${prefix}-thin`}, 'approved', ${JSON.stringify({
      copies: thinCopies,
      listingSlugs: [listingSlugs[0]],
      questionSlugs: [],
      criteria:
        "A synthetic negative fixture confirms that editorial shape alone never bypasses entity publication thresholds.",
      reviewedAt: "2026-09-26T12:00:00.000Z",
      related: [],
    })}::jsonb)
    on conflict (family, slug) do update set editorial = excluded.editorial
  `;
}

beforeAll(async () => {
  if (!databaseUrl)
    throw new Error(
      "TEST_DATABASE_URL is required for prompt 32 directory integration tests",
    );
  clock = vi
    .spyOn(Date, "now")
    .mockReturnValue(new Date("2026-09-27T12:00:00.000Z").getTime());
  sql = postgres(databaseUrl, { max: 12, prepare: false });
  await applyTestSchema(sql);
  database = drizzle(sql, { schema });
  await seedDirectory();
}, 60_000);

afterAll(async () => {
  clock?.mockRestore();
  await sql?.end({ timeout: 5 });
});

describe.sequential("prompt 32 directory PostgreSQL and tRPC contract", () => {
  it("indexes every qualified family and excludes a guarded page", async () => {
    const indexed = (await directoryIndex()).map(({ family, slug }) => ({
      family,
      slug,
    }));
    for (const family of ["best", "role", "topic", "company", "language"])
      expect(indexed).toContainEqual({ family, slug: `${prefix}-${family}` });
    expect(indexed).not.toContainEqual({
      family: "best",
      slug: `${prefix}-thin`,
    });
    await expect(
      guardDirectoryRequest(`/en/best/${prefix}-thin`),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(BestPage).toBeTypeOf("function");
  }, 30_000);

  it("returns attribution on every family, strips restricted bodies, and preserves company evidence", async () => {
    for (const family of [
      "best",
      "role",
      "topic",
      "company",
      "language",
    ] as const) {
      const page = await readDirectoryPage(family, `${prefix}-${family}`);
      expect(page).not.toBeNull();
      expect(page?.listings.every((item) => item.attribution.party)).toBe(true);
      expect(
        page?.questions.every(
          (item) => item.attribution.party && item.body === null,
        ),
      ).toBe(true);
    }
    const company = await readDirectoryPage("company", `${prefix}-company`);
    expect(company?.company).toMatchObject({
      allowsAI: "unknown",
      sourcePublishedAt: "2026-09-01T00:00:00.000Z",
      verificationStatus: "verified",
    });
  });

  it("serves seeded approved listings through the public tRPC boundary", async () => {
    const caller = createCaller(
      makeCtx({ db: database as unknown as Context["db"], locale: "ar" }),
    );
    const result = await caller.listings.search({
      query: "P32 synthetic",
      limit: 20,
    });
    expect(result.total).toBeGreaterThanOrEqual(8);
    expect(
      result.items.some((item) => item.slug === `${prefix}-listing-0`),
    ).toBe(true);
  });

  it("observes listing and company writes in page freshness evidence", async () => {
    const beforeBest = await readDirectoryPage("best", `${prefix}-best`);
    const beforeCompany = await readDirectoryPage(
      "company",
      `${prefix}-company`,
    );
    const changed = "2026-09-27T10:00:00.000Z";
    await sql`
      update prepkit_listings set updated_at = ${changed}::timestamptz
      where slug = ${`${prefix}-listing-0`}
    `;
    await sql`
      update prepkit_companies set updated_at = ${changed}::timestamptz, version = version + 1
      where slug = ${`${prefix}-company`}
    `;
    const afterBest = await readDirectoryPage("best", `${prefix}-best`);
    const afterCompany = await readDirectoryPage(
      "company",
      `${prefix}-company`,
    );
    expect(Date.parse(afterBest!.updatedAt)).toBeGreaterThan(
      Date.parse(beforeBest!.updatedAt),
    );
    expect(Date.parse(afterCompany!.updatedAt)).toBeGreaterThan(
      Date.parse(beforeCompany!.updatedAt),
    );
  });

  it("keeps the guarded page out of the shared discovery index", async () => {
    const paths = (await directoryIndex()).map(
      (page) => `${page.family}:${page.slug}`,
    );
    expect(paths).not.toContain(`best:${prefix}-thin`);
  });
});

describe.sequential("prompt 14 audited directory-page import contract", () => {
  const now = new Date("2026-09-27T12:00:00.000Z");

  it("rejects a future review and a guard failure before any page or audit write", async () => {
    const future = importManifest("p15-future");
    future.pages[0]!.editorial.reviewedAt = "2026-09-28T00:00:00.000Z";
    await expect(
      importDirectoryPages(database, future, { dryRun: false, now }),
    ).rejects.toThrow("directory-page-future-review:best:p15-future");

    const guarded = importManifest("p15-guarded", {
      listingSlugs: importedListingSlugs.slice(0, 3),
    });
    await expect(
      importDirectoryPages(database, guarded, { dryRun: false, now }),
    ).rejects.toThrow("directory-page-guard-failed");
    const [pageCount] = await sql<{ count: number }[]>`
      select count(*)::int as count from prepkit_directory_pages
      where slug in ('p15-future', 'p15-guarded')
    `;
    const [auditCount] = await sql<{ count: number }[]>`
      select count(*)::int as count from prepkit_editorial_audit_events
      where aggregate = 'directory_page' and reason like 'Prompt 15 automated QA:%'
    `;
    expect(pageCount?.count).toBe(0);
    expect(auditCount?.count).toBe(0);
  });

  it("rolls back both the page and audit event in dry-run mode", async () => {
    const report = await importDirectoryPages(
      database,
      importManifest("p15-dry-run"),
      { dryRun: true, now },
    );
    expect(report).toMatchObject({
      dryRun: true,
      approved: 1,
      revised: 0,
      unchanged: 0,
      pages: [{ family: "best", slug: "p15-dry-run", action: "approve" }],
    });
    const [pageCount] = await sql<{ count: number }[]>`
      select count(*)::int as count from prepkit_directory_pages
      where slug = 'p15-dry-run'
    `;
    const [auditCount] = await sql<{ count: number }[]>`
      select count(*)::int as count from prepkit_editorial_audit_events
      where aggregate = 'directory_page' and reason like '%best-p15-dry-run%'
    `;
    expect(pageCount?.count).toBe(0);
    expect(auditCount?.count).toBe(0);
  });

  it("rejects an English answer already owned by another approved page", async () => {
    const owner = importManifest("p15-answer-owner");
    await importDirectoryPages(database, owner, { dryRun: false, now });
    const duplicate = importManifest("p15-answer-copy");
    duplicate.pages[0]!.editorial.copies.en!.answer =
      owner.pages[0]!.editorial.copies.en!.answer;
    await expect(
      importDirectoryPages(database, duplicate, { dryRun: false, now }),
    ).rejects.toThrow("directory-page-duplicate-answer:best:p15-answer-copy");
    const [pageCount] = await sql<{ count: number }[]>`
      select count(*)::int as count from prepkit_directory_pages
      where family = 'best' and slug = 'p15-answer-copy'
    `;
    expect(pageCount?.count).toBe(0);
  });

  it("refuses a derived role roadmap from a permanently link-only source", async () => {
    const roadmapSlug = "p15-link-only-roadmap";
    const [roadmap] = await sql<{ id: string }[]>`
      insert into prepkit_roadmaps
        (slug, title, description, role_id, origin, attribution, status, updated_at)
      values
        (${roadmapSlug}, 'P15 link-only roadmap',
         'A deterministic roadmap that must not qualify for publication.',
         'backend-engineer', 'original',
         ${JSON.stringify(attribution("P15 roadmap fixture", "link-only-roadmap"))}::jsonb,
         'pending', '2026-09-26T00:00:00.000Z'::timestamptz)
      returning id
    `;
    if (!roadmap) throw new Error("P15 link-only roadmap seed failed");
    const [root] = await sql<{ id: string }[]>`
      insert into prepkit_roadmap_nodes
        (roadmap_id, title, position, direct_answer)
      values (${roadmap.id}, 'Root', 0, 'Synthetic root.') returning id
    `;
    if (!root) throw new Error("P15 link-only roadmap root seed failed");
    for (let index = 1; index < 8; index += 1)
      await sql`
        insert into prepkit_roadmap_nodes
          (roadmap_id, title, parent_id, position, direct_answer)
        values (${roadmap.id}, ${`Child ${index}`}, ${root.id}, ${index},
                ${`Synthetic child ${index}.`})
      `;
    await sql`
      update prepkit_roadmaps set status = 'approved' where id = ${roadmap.id}
    `;
    // Simulate a restored pre-guard row to prove the import has its own
    // defense in depth. The trigger is restored before the assertion.
    await sql`alter table prepkit_roadmaps disable trigger prepkit_roadmaps_rights_guard`;
    try {
      await sql`
        update prepkit_roadmaps
        set origin = 'derived', source_repo = 'developer-roadmap',
            source_commit = ${"4".repeat(40)}, license = 'non-redistributable',
            last_synced = '2026-09-26T00:00:00.000Z'::timestamptz
        where id = ${roadmap.id}
      `;
    } finally {
      await sql`alter table prepkit_roadmaps enable trigger prepkit_roadmaps_rights_guard`;
    }
    await expect(
      importDirectoryPages(
        database,
        importManifest("p15-link-only-role", {
          family: "role",
          roadmapSlug,
          listingSlugs: importedListingSlugs.slice(0, 5),
        }),
        { dryRun: false, now },
      ),
    ).rejects.toThrow(
      "role:p15-link-only-role: roadmap:p15-link-only-roadmap, roadmap",
    );
  });

  it("approves, replays unchanged, and revises through one append-only audit event per change", async () => {
    const first = importManifest("p15-audited");
    await expect(
      importDirectoryPages(database, first, { dryRun: false, now }),
    ).resolves.toMatchObject({ approved: 1, revised: 0, unchanged: 0 });
    await expect(
      importDirectoryPages(database, first, { dryRun: false, now }),
    ).resolves.toMatchObject({ approved: 0, revised: 0, unchanged: 1 });
    const revised = importManifest("p15-audited", {
      answerRevision: "second",
    });
    await expect(
      importDirectoryPages(database, revised, {
        dryRun: false,
        now: new Date("2026-09-27T13:00:00.000Z"),
      }),
    ).resolves.toMatchObject({ approved: 0, revised: 1, unchanged: 0 });
    const [row] = await sql<
      {
        status: string;
        answer: string;
        audits: number;
        actions: string[];
      }[]
    >`
      select p.status, p.editorial->'copies'->'en'->>'answer' as answer,
             count(a.id)::int as audits,
             array_agg(a.action order by a.created_at, a.action) as actions
      from prepkit_directory_pages p
      join prepkit_editorial_audit_events a
        on a.aggregate = 'directory_page' and a.entity_id = p.id
      where p.family = 'best' and p.slug = 'p15-audited'
      group by p.id
    `;
    expect(row).toMatchObject({
      status: "approved",
      answer: expect.stringContaining("second reviewed answer"),
      audits: 2,
      actions: ["approve", "revise"],
    });
  });

  it("rolls back a page when immutable audit evidence conflicts", async () => {
    const manifest = importManifest("p15-conflict");
    const hash = editorialHash(manifest.pages[0]!.editorial);
    const idempotencyKey = createHash("sha256")
      .update(`directory_page:best:p15-conflict:${hash}`)
      .digest("hex");
    await sql`
      insert into prepkit_editorial_audit_events
        (actor_user_id, aggregate, entity_id, action, reason,
         idempotency_key, request_hash, verified_at)
      values
        (${DIRECTORY_PAGE_ACTOR}, 'directory_page', ${randomUUID()}, 'approve',
         'Synthetic conflict fixture', ${idempotencyKey}, ${"0".repeat(64)},
         '2026-09-26T12:00:00.000Z'::timestamptz)
    `;
    await expect(
      importDirectoryPages(database, manifest, { dryRun: false, now }),
    ).rejects.toThrow("directory-page-audit-conflict");
    const [pageCount] = await sql<{ count: number }[]>`
      select count(*)::int as count from prepkit_directory_pages
      where family = 'best' and slug = 'p15-conflict'
    `;
    expect(pageCount?.count).toBe(0);
  });

  it("runs the one-shot CLI without Redis and exposes only allowlisted errors", () => {
    const temporary = mkdtempSync(path.join(tmpdir(), "prepkit-p15-cli-"));
    try {
      const validPath = path.join(temporary, "valid.json");
      const futurePath = path.join(temporary, "future.json");
      writeFileSync(validPath, JSON.stringify(importManifest("p15-cli")));
      const future = importManifest("p15-cli-future");
      future.pages[0]!.editorial.reviewedAt = "2099-09-28T00:00:00.000Z";
      writeFileSync(futurePath, JSON.stringify(future));
      const environment = {
        ...process.env,
        DATABASE_URL: databaseUrl,
        REDIS_URL: "redis://127.0.0.1:1/15",
        TZ: "UTC",
      };
      const success = spawnSync(
        process.execPath,
        [
          "scripts/run-prepkit-ingestion.mjs",
          "scripts/prepkit-seed/cli.ts",
          "directory-pages-dry-run",
          `--file=${validPath}`,
        ],
        {
          cwd: process.cwd(),
          env: environment,
          encoding: "utf8",
          timeout: 30_000,
        },
      );
      expect(success.status, success.stderr).toBe(0);
      expect(JSON.parse(success.stdout)).toMatchObject({
        dryRun: true,
        approved: 1,
      });

      const failure = spawnSync(
        process.execPath,
        [
          "scripts/run-prepkit-ingestion.mjs",
          "scripts/prepkit-seed/cli.ts",
          "directory-pages-import",
          `--file=${futurePath}`,
        ],
        {
          cwd: process.cwd(),
          env: environment,
          encoding: "utf8",
          timeout: 30_000,
        },
      );
      expect(failure.status).toBe(1);
      expect(failure.stderr.trim()).toBe(
        "directory-page-future-review:best:p15-cli-future",
      );
      expect(failure.stderr).not.toContain(databaseUrl);
      expect(failure.stderr).not.toContain("127.0.0.1:1");
      expect(failure.stderr).not.toContain("Error:");
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  }, 60_000);
});
