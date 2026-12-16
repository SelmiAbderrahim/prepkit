/** @vitest-environment node */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { applyRoadmapPractice } from "../../../scripts/prepkit-seed/roadmap-practice";
import { applyRoadmapSeed } from "../../../scripts/prepkit-seed/roadmaps";
import { applyTestSchema } from "../../test/db-schema";
import { fixtureQuestion } from "../../test/fixtures/original-questions";
import { derivedRecordsForCommit } from "../prepkit/ingestion";
import { practiceQuestionSteps, roadmapBySlug } from "../prepkit/roadmaps";
import * as schema from "./schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const ACTOR = "61150000-0000-4000-8000-000000000001";
const MEMBER = "61150000-0000-4000-8000-000000000002";
const COMMIT = "e1d28e8886c0b6ff3e50da991ce0e895134ddc59";
const PINNED =
  "data/prepkit-seed/repository-recordings/tech-interview-handbook/e1d28e8886c0b6ff3e50da991ce0e895134ddc59/files/apps/website/contents/_components/QuestionGroups.json";
const now = new Date("2026-10-02T12:00:00.000Z");
const outcomeLocales = {
  es: "Explica el resultado revisado de esta etapa.",
  fr: "Explique le résultat validé de cette étape.",
  de: "Erkläre das geprüfte Lernziel dieses Schritts.",
  ar: "اشرح نتيجة التعلم التي تمت مراجعتها لهذه الخطوة.",
  ru: "Объясните проверенную учебную цель этого шага.",
  zh: "说明这个步骤经过审核的学习目标。",
  ja: "この手順で確認済みの学習目標を説明する。",
};

const baseline = JSON.parse(
  readFileSync("data/prepkit-seed/roadmap-definitions.prompt61.json", "utf8"),
);
const grind = baseline.roadmaps.find(
  (roadmap: { slug: string }) => roadmap.slug === "grind-75-by-topic",
);
const grindSlugs: string[] = Object.values(
  JSON.parse(readFileSync(PINNED, "utf8")) as Record<
    string,
    Array<{ slug: string }>
  >,
)
  .flat()
  .map((question) => question.slug);

const original = {
  slug: "p61-seed-original",
  title: "P61 synthetic original path",
  description: "Synthetic original roadmap for the seed contract.",
  roleId: "backend-engineer",
  topicId: null,
  origin: "original",
  selection: { mode: "minimum-nodes", minimumResolvedNodes: 2 },
  nodes: [
    {
      key: "root",
      parentKey: null,
      title: "Root",
      directAnswer: "Start here.",
      position: 0,
      targets: [],
    },
    {
      key: "one",
      parentKey: "root",
      title: "One",
      directAnswer: "First step.",
      position: 0,
      targets: [{ kind: "listing", slug: "p61-seed-listing-a" }],
    },
    {
      key: "two",
      parentKey: "root",
      title: "Two",
      directAnswer: "Second step.",
      position: 1,
      targets: [
        { kind: "listing", slug: "p61-seed-listing-b" },
        { kind: "listing", slug: "p61-seed-pending" },
      ],
    },
    {
      key: "three",
      parentKey: "root",
      title: "Three",
      directAnswer: "Has no approved target.",
      position: 2,
      targets: [{ kind: "listing", slug: "p61-seed-missing" }],
    },
  ],
};
const existing = { ...original, slug: "p61-seed-existing" };
const file = (roadmaps: unknown[]) => ({
  version: 1,
  reviewedAt: "2026-10-02T00:00:00.000Z",
  roadmaps,
});

function upgradedOriginal(revision = 2) {
  const value = structuredClone(original);
  return {
    ...value,
    revision,
    nodes: value.nodes.map((node) => ({
      ...node,
      learningOutcome: `Explain the reviewed outcome for ${node.key}.`,
      learningOutcomeLocales: outcomeLocales,
      effortHours: 2,
      ...(node.key === "root" || node.key === "three"
        ? {
            support: {
              level: "weak" as const,
              reason:
                "The approved catalog has fewer than two relevant records.",
            },
          }
        : {}),
      ...(node.key === "one"
        ? {
            targets: [
              ...node.targets,
              { kind: "listing" as const, slug: "p61-seed-listing-c" },
            ],
          }
        : {}),
    })),
  };
}

function originalWithSlug(slug: string) {
  return { ...structuredClone(original), slug };
}

function upgradedWithSlug(slug: string, revision = 2) {
  return { ...upgradedOriginal(revision), slug };
}

let sql: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle<typeof schema>>;

async function listing(slug: string, status: "approved" | "pending") {
  const [row] = await db
    .insert(schema.listings)
    .values({
      slug,
      title: `Synthetic ${slug}`,
      description: "Original deterministic fixture.",
      url: `https://example.invalid/${slug}`,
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
    })
    .returning({ id: schema.listings.id });
  if (status === "approved" && row)
    await db
      .update(schema.listings)
      .set({ status })
      .where(eq(schema.listings.id, row.id));
}

async function snapshot() {
  return sql`
    select
      (select count(*)::int from prepkit_roadmaps) as roadmaps,
      (select md5(string_agg(id::text || slug || status || version::text || updated_at::text || attribution::text, ',' order by id)) from prepkit_roadmaps) as roadmap_hash,
      (select md5(coalesce(string_agg(id::text || roadmap_id::text || coalesce(parent_id::text, '') || position::text || title, ',' order by id), '')) from prepkit_roadmap_nodes) as node_hash,
      (select md5(coalesce(string_agg(id::text || node_id::text || coalesce(listing_id::text, '') || coalesce(question_id::text, '') || position::text, ',' order by id), '')) from prepkit_roadmap_node_resources) as resource_hash,
      (select count(*)::int from prepkit_editorial_audit_events where aggregate = 'roadmap') as audits
  `;
}

beforeAll(async () => {
  if (!databaseUrl)
    throw new Error("TEST_DATABASE_URL is required for roadmap seed tests");
  sql = postgres(databaseUrl, { prepare: false, max: 4, onnotice: () => {} });
  await applyTestSchema(sql);
  execFileSync(process.execPath, ["scripts/seed-prepkit-registries.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
  db = drizzle(sql, { schema });
  await sql`insert into users (id, email, email_verified) values
    (${ACTOR}, 'p61-seed-admin@example.invalid', true),
    (${MEMBER}, 'p61-seed-member@example.invalid', true)`;
  await db.insert(schema.memberRoles).values({ userId: ACTOR, role: "admin" });
  await listing("p61-seed-listing-a", "approved");
  await listing("p61-seed-listing-b", "approved");
  await listing("p61-seed-listing-c", "approved");
  await listing("p61-seed-pending", "pending");
  // Grind 75's topic notes link the handbook cheatsheet listings.
  for (const slug of new Set<string>(
    grind.nodes.flatMap((node: { targets: { kind: string; slug: string }[] }) =>
      node.targets.filter((t) => t.kind === "listing").map((t) => t.slug),
    ),
  ))
    await listing(slug, "approved");
  await sql`insert into prepkit_question_patterns (id, slug, name_key, sort_order, published_at)
    values ('arrays', 'arrays', 'prepkit.questionPatterns.arrays', 10, ${now.toISOString()})
    on conflict do nothing`;
  // The pinned Grind 75 questions, approved except one until the last test.
  for (const slug of grindSlugs) {
    await sql`
      insert into prepkit_questions (slug, title, topic_id, pattern_id,
        difficulty, external_url, source, license, source_repo, source_commit,
        last_synced, attribution, list_memberships, status)
      values (${slug}, ${`Synthetic ${slug}`}, 'arrays', 'arrays', 'easy',
        ${`https://leetcode.com/problems/${slug}/`}, 'tech-interview-handbook',
        'mit', 'tech-interview-handbook', ${COMMIT}, ${now.toISOString()},
        ${JSON.stringify({ party: "Yangshun Tay" })}::jsonb, '["grind_75"]'::jsonb,
        ${slug === "two-sum" ? "pending" : "approved"})`;
  }
}, 60_000);

afterAll(async () => {
  await sql?.end({ timeout: 5 });
});

describe.sequential("prompt 61 roadmap seed apply", () => {
  it("never changes an existing roadmap slug", async () => {
    const [row] = await db
      .insert(schema.roadmaps)
      .values({
        slug: existing.slug,
        title: "Hand-edited roadmap",
        description: "Must stay exactly as it is.",
        roleId: "backend-engineer",
        origin: "original",
        status: "pending",
      })
      .returning();
    const result = await applyRoadmapSeed(db, ACTOR, file([existing]), {
      now,
    });
    expect(result.roadmaps).toEqual([
      {
        slug: existing.slug,
        outcome: "exists",
        id: row?.id,
        status: "pending",
        // 3x prompt 10: a slug the seeder never wrote is not upgraded.
        reason: "not-seed-owned",
        revision: null,
      },
    ]);
    const [after] = await db
      .select()
      .from(schema.roadmaps)
      .where(eq(schema.roadmaps.slug, existing.slug));
    expect(after).toEqual(row);
  });

  it("dry run reports without writing", async () => {
    const before = await snapshot();
    const result = await applyRoadmapSeed(db, ACTOR, file([original]), {
      now,
      dryRun: true,
    });
    expect(result.dryRun).toBe(true);
    expect(result.roadmaps[0]).toMatchObject({ outcome: "created" });
    expect(await snapshot()).toEqual(before);
  });

  it("rolls back earlier roadmap writes when a later database write fails", async () => {
    const first = structuredClone(original);
    first.slug = "a-prompt11-rollback-first";
    const failing = structuredClone(original);
    failing.slug = "z-prompt11-rollback-failure";
    const before = await snapshot();

    await sql`
      create function prepkit_prompt11_force_rollback() returns trigger
      language plpgsql as $$
      begin
        if new.slug = 'z-prompt11-rollback-failure' then
          raise exception 'prompt11 forced rollback';
        end if;
        return new;
      end $$
    `;
    await sql`
      create trigger prepkit_prompt11_force_rollback
      before insert on prepkit_roadmaps
      for each row execute function prepkit_prompt11_force_rollback()
    `;

    try {
      await expect(
        applyRoadmapSeed(db, ACTOR, file([first, failing]), { now }),
      ).rejects.toMatchObject({
        cause: { message: "prompt11 forced rollback" },
      });
    } finally {
      await sql`drop trigger prepkit_prompt11_force_rollback on prepkit_roadmaps`;
      await sql`drop function prepkit_prompt11_force_rollback()`;
    }

    expect(await snapshot()).toEqual(before);
  });

  it("creates originals from approved targets and skips an incomplete Grind 75", async () => {
    const result = await applyRoadmapSeed(db, ACTOR, file([original, grind]), {
      now,
    });
    expect(result.roadmaps[0]).toMatchObject({
      slug: original.slug,
      outcome: "created",
      resolvedNodes: 2,
      resolvedTargets: 2,
      totalTargets: 4,
      droppedNodes: ["three"],
      unresolved: [
        { nodeKey: "two", kind: "listing", slug: "p61-seed-pending" },
        { nodeKey: "three", kind: "listing", slug: "p61-seed-missing" },
      ],
    });
    expect(result.roadmaps[1]).toMatchObject({
      slug: "grind-75-by-topic",
      outcome: "skipped",
      reason: "unresolved-targets",
      unresolved: [
        { nodeKey: "topic-array", kind: "question", slug: "two-sum" },
      ],
    });
    const [created] = await db
      .select()
      .from(schema.roadmaps)
      .where(eq(schema.roadmaps.slug, original.slug));
    expect(created).toMatchObject({ status: "approved", origin: "original" });
    const nodes = await db
      .select()
      .from(schema.roadmapNodes)
      .where(eq(schema.roadmapNodes.roadmapId, created?.id as string));
    expect(nodes.map((node) => node.title).sort()).toEqual([
      "One",
      "Root",
      "Two",
    ]);
    expect(
      await db
        .select()
        .from(schema.roadmaps)
        .where(eq(schema.roadmaps.slug, "grind-75-by-topic")),
    ).toEqual([]);
  });

  it("is stable on a repeat run: no writes, same ids", async () => {
    const before = await snapshot();
    const result = await applyRoadmapSeed(db, ACTOR, file([original, grind]), {
      now,
    });
    expect(result.roadmaps.map((r) => r.outcome)).toEqual([
      "exists",
      "skipped",
    ]);
    expect(await snapshot()).toEqual(before);
  });

  it("applies reviewed step practice questions, replays, refuses unapproved ones and feeds the read model (prompt 64 P1-2)", async () => {
    for (const [slug, status] of [
      ["p64-practice-approved", "approved"],
      ["p64-practice-pending", "pending"],
    ] as const) {
      const question = fixtureQuestion(slug);
      await db.insert(schema.originalQuestions).values({
        slug,
        kind: question.kind,
        topicId: question.topicId,
        patternId: question.patternId,
        languageId: question.languageId,
        roleIds: question.roleIds,
        difficulty: question.difficulty,
        snippet: question.snippet,
        copies: question.copies,
        contentHash: (slug.endsWith("approved") ? "a" : "b").repeat(64),
        status,
        reviewedAt: now,
      });
    }
    const definitions = file([original]);
    const practice = (slugs: string[]) => ({
      version: 1,
      reviewedAt: "2026-12-10T00:00:00.000Z",
      roadmaps: [
        { slug: original.slug, steps: [{ key: "one", practice: slugs }] },
      ],
    });
    await expect(
      applyRoadmapPractice(
        db,
        ACTOR,
        practice(["p64-practice-pending"]),
        definitions,
      ),
    ).rejects.toThrow(
      /^roadmap-practice-invalid\nunapproved-question:p61-seed-original:one:p64-practice-pending$/,
    );
    const dry = await applyRoadmapPractice(
      db,
      ACTOR,
      practice(["p64-practice-approved"]),
      definitions,
      { dryRun: true },
    );
    expect(dry.roadmaps[0]).toMatchObject({ outcome: "applied", rows: 1 });
    expect(await db.select().from(schema.roadmapNodePractice)).toEqual([]);
    const applied = await applyRoadmapPractice(
      db,
      ACTOR,
      practice(["p64-practice-approved"]),
      definitions,
    );
    expect(applied.roadmaps[0]).toMatchObject({ outcome: "applied", rows: 1 });
    const replay = await applyRoadmapPractice(
      db,
      ACTOR,
      practice(["p64-practice-approved"]),
      definitions,
    );
    expect(replay.roadmaps[0]).toMatchObject({ outcome: "unchanged" });
    // The practice write is not an editor edit: the definition seed still
    // owns the roadmap and can upgrade it later.
    const audit = await sql<{ aggregate: string }[]>`
      select e.aggregate from prepkit_editorial_audit_events e
      join prepkit_roadmaps r on r.id = e.entity_id
      where r.slug = ${original.slug} and e.reason like '%practice%'`;
    expect(audit.map((row) => row.aggregate)).toEqual(["roadmap_practice"]);
    // Rows lost to a cascade come back on the next run as a new audited write.
    await sql`delete from prepkit_roadmap_node_practice`;
    const restored = await applyRoadmapPractice(
      db,
      ACTOR,
      practice(["p64-practice-approved"]),
      definitions,
    );
    expect(restored.roadmaps[0]).toMatchObject({ outcome: "applied", rows: 1 });
    const seedAgain = await applyRoadmapSeed(db, ACTOR, definitions, { now });
    expect(seedAgain.roadmaps[0]).toMatchObject({
      outcome: "exists",
      reason: "current",
    });

    const detail = await roadmapBySlug(db, original.slug);
    const one = detail.root.children.find((node) => node.title === "One");
    expect(one?.practice).toEqual([
      {
        slug: "p64-practice-approved",
        difficulty: "medium",
        titles: expect.objectContaining({
          en: "Fixture question p64-practice-approved en",
          ja: "Fixture question p64-practice-approved ja",
        }),
      },
    ]);
    const [question] = await db
      .select({ id: schema.originalQuestions.id })
      .from(schema.originalQuestions)
      .where(eq(schema.originalQuestions.slug, "p64-practice-approved"));
    expect(await practiceQuestionSteps(db, question?.id as string)).toEqual([
      {
        roadmapSlug: original.slug,
        roadmapTitle: original.title,
        nodeId: one?.id,
        stepTitle: "One",
      },
    ]);
    // A retired question disappears from the step and the back links.
    await sql`update prepkit_original_questions set status = 'retired'
      where slug = 'p64-practice-approved'`;
    const after = await roadmapBySlug(db, original.slug);
    expect(
      after.root.children.find((node) => node.title === "One")?.practice,
    ).toBeUndefined();
    await sql`update prepkit_original_questions set status = 'approved'
      where slug = 'p64-practice-approved'`;
  });

  it("upgrades additively, preserves tree ids and member state, reports absent nodes, and replays", async () => {
    const base = originalWithSlug("p11-additive-upgrade");
    await applyRoadmapSeed(db, ACTOR, file([base]), { now });
    const [roadmap] = await db
      .select()
      .from(schema.roadmaps)
      .where(eq(schema.roadmaps.slug, base.slug));
    const beforeNodes = await db
      .select()
      .from(schema.roadmapNodes)
      .where(eq(schema.roadmapNodes.roadmapId, roadmap!.id));
    const root = beforeNodes.find((node) => node.parentId === null)!;
    const custom = beforeNodes.find((node) => node.title === "One")!;
    await db
      .update(schema.roadmapNodes)
      .set({
        learningOutcome: "Keep this editor-reviewed outcome unchanged.",
        effortHours: 9,
      })
      .where(eq(schema.roadmapNodes.id, custom.id));
    await db.insert(schema.roadmapProgress).values({
      userId: MEMBER,
      roadmapId: roadmap!.id,
      completedNodeIds: [root.id],
    });
    await db.insert(schema.favorites).values({
      userId: MEMBER,
      targetType: "roadmap",
      targetId: roadmap!.id,
    });
    const memberBefore = await sql`
      select
        (select md5(string_agg(user_id::text || roadmap_id::text || completed_node_ids::text || version::text, ',' order by user_id)) from prepkit_roadmap_progress where roadmap_id=${roadmap!.id}) as progress_hash,
        (select md5(string_agg(user_id::text || target_type || target_id::text, ',' order by user_id)) from prepkit_favorites where target_id=${roadmap!.id}) as favorite_hash
    `;
    const upgraded = upgradedWithSlug(base.slug);
    const result = await applyRoadmapSeed(
      db,
      ACTOR,
      {
        version: 2,
        reviewedAt: "2026-10-05T00:00:00.000Z",
        roadmaps: [upgraded],
      },
      {
        now: new Date("2026-10-05T12:00:00.000Z"),
        previous: file([base]),
      },
    );
    expect(result.roadmaps[0]).toMatchObject({
      outcome: "upgraded",
      fromRevision: 1,
      toRevision: 2,
      matchedNodes: 3,
      notPresent: ["three"],
      outcomesAdded: 2,
      localesAdded: 2,
      effortAdded: 2,
      resourcesAdded: 1,
    });
    const afterNodes = await db
      .select()
      .from(schema.roadmapNodes)
      .where(eq(schema.roadmapNodes.roadmapId, roadmap!.id));
    expect(
      afterNodes.map(({ id, parentId, title, position }) => ({
        id,
        parentId,
        title,
        position,
      })),
    ).toEqual(
      beforeNodes.map(({ id, parentId, title, position }) => ({
        id,
        parentId,
        title,
        position,
      })),
    );
    expect(afterNodes.find((node) => node.id === custom.id)).toMatchObject({
      learningOutcome: "Keep this editor-reviewed outcome unchanged.",
      learningOutcomeLocales: null,
      effortHours: 9,
    });
    expect(
      await sql`
      select
        (select md5(string_agg(user_id::text || roadmap_id::text || completed_node_ids::text || version::text, ',' order by user_id)) from prepkit_roadmap_progress where roadmap_id=${roadmap!.id}) as progress_hash,
        (select md5(string_agg(user_id::text || target_type || target_id::text, ',' order by user_id)) from prepkit_favorites where target_id=${roadmap!.id}) as favorite_hash
    `,
    ).toEqual(memberBefore);
    const beforeReplay = await snapshot();
    expect(
      (
        await applyRoadmapSeed(
          db,
          ACTOR,
          {
            version: 2,
            reviewedAt: "2026-10-05T00:00:00.000Z",
            roadmaps: [upgraded],
          },
          { previous: file([base]) },
        )
      ).roadmaps[0],
    ).toMatchObject({ outcome: "exists", reason: "current", revision: 2 });
    expect(await snapshot()).toEqual(beforeReplay);
  });

  it("reports edited-after-seed and leaves the edited roadmap unchanged", async () => {
    const base = originalWithSlug("p11-edited-after-seed");
    await applyRoadmapSeed(db, ACTOR, file([base]), { now });
    const [created] = await db
      .select({ id: schema.roadmaps.id })
      .from(schema.roadmaps)
      .where(eq(schema.roadmaps.slug, base.slug));
    const roadmapId = created!.id;
    await db.insert(schema.editorialAuditEvents).values({
      actorUserId: ACTOR,
      aggregate: "roadmap",
      entityId: roadmapId,
      action: "update",
      reason: "Synthetic editor change after the seed.",
      idempotencyKey: "prompt11-edited-after-seed",
      requestHash: "e".repeat(64),
    });
    const before = await snapshot();

    const result = await applyRoadmapSeed(
      db,
      ACTOR,
      {
        version: 2,
        reviewedAt: "2026-10-05T00:00:00.000Z",
        roadmaps: [upgradedWithSlug(base.slug)],
      },
      { previous: file([base]) },
    );

    expect(result.roadmaps[0]).toMatchObject({
      outcome: "exists",
      reason: "edited-after-seed",
      revision: 1,
    });
    expect(await snapshot()).toEqual(before);
  });

  it("reports stored tree drift and never repairs it", async () => {
    const base = originalWithSlug("p11-stored-drift");
    await applyRoadmapSeed(db, ACTOR, file([base]), { now });
    const [created] = await db
      .select({ id: schema.roadmaps.id })
      .from(schema.roadmaps)
      .where(eq(schema.roadmaps.slug, base.slug));
    const roadmapId = created!.id;
    const [child] = await db
      .select({ id: schema.roadmapNodes.id })
      .from(schema.roadmapNodes)
      .where(eq(schema.roadmapNodes.roadmapId, roadmapId))
      .limit(1);
    await db
      .update(schema.roadmapNodes)
      .set({ title: "Stored title drift" })
      .where(eq(schema.roadmapNodes.id, child!.id));
    const before = await snapshot();

    const result = await applyRoadmapSeed(
      db,
      ACTOR,
      {
        version: 2,
        reviewedAt: "2026-10-05T00:00:00.000Z",
        roadmaps: [upgradedWithSlug(base.slug)],
      },
      { previous: file([base]) },
    );

    expect(result.roadmaps[0]).toMatchObject({
      outcome: "exists",
      reason: "drift",
      revision: 1,
    });
    expect(await snapshot()).toEqual(before);
  });

  it("serializes concurrent revision upgrades into one audit and one version bump", async () => {
    const base = originalWithSlug("p11-concurrent-upgrade");
    await applyRoadmapSeed(db, ACTOR, file([base]), { now });
    const revision2 = upgradedWithSlug(base.slug);
    const revision3 = upgradedWithSlug(base.slug, 3);
    const v2File = {
      version: 2,
      reviewedAt: "2026-10-05T00:00:00.000Z",
      roadmaps: [revision2],
    };
    const v3File = {
      version: 2,
      reviewedAt: "2026-10-05T01:00:00.000Z",
      roadmaps: [revision3],
    };
    const upgradeClock = new Date("2026-10-05T12:00:00.000Z");
    await applyRoadmapSeed(db, ACTOR, v2File, {
      previous: file([base]),
      now: upgradeClock,
    });
    const results = await Promise.all([
      applyRoadmapSeed(db, ACTOR, v3File, {
        previous: v2File,
        now: upgradeClock,
      }),
      applyRoadmapSeed(db, ACTOR, v3File, {
        previous: v2File,
        now: upgradeClock,
      }),
    ]);
    expect(
      results
        .flatMap((result) => result.roadmaps.map((row) => row.outcome))
        .sort(),
    ).toEqual(["exists", "upgraded"]);
    const auditRows = await sql<{ count: number }[]>`
      select count(*)::int as count from prepkit_editorial_audit_events
      where aggregate='roadmap' and reason like '%3x prompt 10%'
        and entity_id=(select id from prepkit_roadmaps where slug=${base.slug})
    `;
    expect(auditRows[0]?.count).toBe(2);
    expect(
      (
        await db
          .select({ version: schema.roadmaps.version })
          .from(schema.roadmaps)
          .where(eq(schema.roadmaps.slug, base.slug))
      )[0]?.version,
    ).toBe(3);
  });

  it("creates the derived Grind 75 roadmap with full provenance once all 75 are approved", async () => {
    await sql`update prepkit_questions set status = 'approved' where slug = 'two-sum'`;
    const result = await applyRoadmapSeed(db, ACTOR, file([grind]), { now });
    expect(result.roadmaps[0]).toMatchObject({
      outcome: "created",
      resolvedTargets: 91,
      totalTargets: 91,
      unresolved: [],
    });
    const [roadmap] = await db
      .select()
      .from(schema.roadmaps)
      .where(eq(schema.roadmaps.slug, "grind-75-by-topic"));
    expect(roadmap).toMatchObject({
      origin: "derived",
      status: "approved",
      sourceRepo: "tech-interview-handbook",
      sourceCommit: COMMIT,
      license: "mit",
      lastSynced: now,
    });
    expect(roadmap?.attribution).toMatchObject({
      party: "Yangshun Tay",
      acquisitionMethod: "github-api",
      section: "directory",
      sourceUrl: `https://github.com/yangshun/tech-interview-handbook/blob/${COMMIT}/apps/website/contents/_components/QuestionGroups.json`,
      licenseSnapshotHash:
        "32fa4846f7ff3795bc51bfeb7d2a902d69a3e06f74ad472702bcff587009bc2e",
    });
    expect(roadmap?.attribution.notice).toContain("MIT License");
    expect(roadmap?.attribution.modificationNote).toMatch(/regrouped/);
    expect(roadmap?.attribution.contentHash).toMatch(/^[a-f0-9]{64}$/);
    const [{ count }] = (await sql`
      select count(*)::int as count from prepkit_roadmap_node_resources r
      join prepkit_roadmap_nodes n on n.id = r.node_id
      where n.roadmap_id = ${roadmap?.id as string} and r.resource_type = 'question'
    `) as unknown as [{ count: number }];
    expect(count).toBe(75);
    // Takedown and rights checks find it by repository and commit.
    const records = await derivedRecordsForCommit(
      db as never,
      "tech-interview-handbook",
      COMMIT,
    );
    expect(records).toContainEqual({
      entityType: "roadmap",
      entityId: roadmap?.id,
      sourceCommit: COMMIT,
      sourcePath: "apps/website/contents/_components/QuestionGroups.json",
      state: "active",
    });
    expect(
      await derivedRecordsForCommit(
        db as never,
        "tech-interview-handbook",
        "0".repeat(40),
      ),
    ).toEqual([]);
    const again = await snapshot();
    await applyRoadmapSeed(db, ACTOR, file([grind]), { now });
    expect(await snapshot()).toEqual(again);
  });

  it("refuses a non-admin actor and a tampered Grind collection", async () => {
    await expect(
      applyRoadmapSeed(db, MEMBER, file([original]), { now }),
    ).rejects.toThrow("seed-admin-required");
    const tampered = structuredClone(grind);
    tampered.nodes[1].targets.pop();
    await expect(
      applyRoadmapSeed(db, ACTOR, file([tampered]), { now }),
    ).rejects.toThrow("roadmap-seed-collection-mismatch");
  });
});
