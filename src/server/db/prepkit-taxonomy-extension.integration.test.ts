// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { REGISTRY_SEED_VERSION } from "@/lib/prepkit/registries";
import * as schema from "@/server/db/schema";
import { writeRoadmap } from "@/server/prepkit/roadmap-editor";
import { roadmapBySlug } from "@/server/prepkit/roadmaps";

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const SOURCE_DATABASE = "prepkit03_pre0028";
const UPGRADE_DATABASE = "prepkit03_upgrade";
const ADMIN_ID = "03000000-0000-4000-8000-000000000001";
const FIXED = "2026-10-03T12:00:00.000Z";

let admin: ReturnType<typeof postgres>;
let sql: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle<typeof schema>>;
/** The stored node tree, as an editor would load it. */
async function editableRoadmap(id: string) {
  const nodes = await db
    .select()
    .from(schema.roadmapNodes)
    .where(eq(schema.roadmapNodes.roadmapId, id))
    .orderBy(schema.roadmapNodes.position, schema.roadmapNodes.id);
  const resources = nodes.length
    ? await db
        .select()
        .from(schema.roadmapNodeResources)
        .where(
          inArray(
            schema.roadmapNodeResources.nodeId,
            nodes.map((node) => node.id),
          ),
        )
        .orderBy(schema.roadmapNodeResources.position)
    : [];
  return {
    nodes: nodes.map((node) => ({
      id: node.id,
      parentId: node.parentId,
      title: node.title,
      position: node.position,
      directAnswer: node.directAnswer,
      learningOutcome: node.learningOutcome,
      effortHours: node.effortHours,
      resources: resources
        .filter((resource) => resource.nodeId === node.id)
        .map((resource) => ({
          id: resource.id,
          resourceType: resource.resourceType,
          listingId: resource.listingId,
          questionId: resource.questionId,
          externalUrl: resource.externalUrl,
          externalTitle: resource.externalTitle,
          attribution: resource.attribution,
        })),
    })),
  };
}

let beforeUpgrade: { listings: number; editorialHash: string; nodes: number };

function databaseUrl(name: string): string {
  if (!TEST_DATABASE_URL)
    throw new Error(
      "TEST_DATABASE_URL is required for prompt 03 taxonomy extension tests",
    );
  const url = new URL(TEST_DATABASE_URL);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !["127.0.0.1", "localhost"].includes(url.hostname)
  )
    throw new Error(
      "TEST_DATABASE_URL must target the local disposable PostgreSQL service",
    );
  url.pathname = `/${name}`;
  return url.toString();
}

function migrationFiles() {
  return readdirSync(path.resolve("drizzle"))
    .filter((file) => /^\d{4}_.+\.sql$/.test(file))
    .sort();
}

async function applyMigration(
  client: ReturnType<typeof postgres>,
  file: string,
) {
  const source = readFileSync(path.resolve("drizzle", file), "utf8");
  for (const statement of source.split("--> statement-breakpoint")) {
    const value = statement.trim();
    if (value) await client.unsafe(value);
  }
}

const localeCopy = Object.fromEntries(
  ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"].map((locale) => [
    locale,
    {
      summary: `${locale} deterministic editorial summary for migration testing.`,
      coverage: ["One deterministic coverage point"],
      practice: "Practice the synthetic example before reviewing the result.",
      limitations: "This fixture is not production content.",
      access: "Available only in the disposable test database.",
    },
  ]),
);

const validEditorial = {
  version: 1,
  reviewedAt: FIXED,
  sourceContentHash: "a".repeat(64),
  levels: ["early-career"],
  format: "guide",
  locales: localeCopy,
  evidence: [
    {
      claim: "summary",
      path: "fixtures/prompt-03.md",
      sha256: "b".repeat(64),
      locator: "synthetic fixture",
    },
  ],
};

async function snapshot(client: ReturnType<typeof postgres>) {
  const [row] = await client<
    { listings: number; editorialHash: string; nodes: number }[]
  >`
    select
      (select count(*)::int from prepkit_listings) as listings,
      (select md5(editorial::text) from prepkit_listings where slug='p03-upgrade') as "editorialHash",
      (select count(*)::int from prepkit_roadmap_nodes) as nodes
  `;
  if (!row) throw new Error("prompt 03 snapshot missing");
  return row;
}

function runSeeder(script: string) {
  return execFileSync(process.execPath, [script], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl(UPGRADE_DATABASE),
      TZ: "UTC",
    },
    encoding: "utf8",
  }).trim();
}

beforeAll(async () => {
  admin = postgres(databaseUrl("postgres"), { max: 1, prepare: false });
  await admin.unsafe(
    `DROP DATABASE IF EXISTS "${UPGRADE_DATABASE}" WITH (FORCE)`,
  );
  await admin.unsafe(
    `DROP DATABASE IF EXISTS "${SOURCE_DATABASE}" WITH (FORCE)`,
  );
  await admin.unsafe(`CREATE DATABASE "${SOURCE_DATABASE}"`);

  const source = postgres(databaseUrl(SOURCE_DATABASE), {
    max: 1,
    prepare: false,
    onnotice: () => {},
  });
  // A real pre-0028 clone: later migrations (3x prompt 10's 0030 builds on
  // 0028's columns) are applied after 0028 on the upgrade copy below.
  for (const file of migrationFiles().filter((file) => file < "0028_"))
    await applyMigration(source, file);

  await source`
    insert into prepkit_roles (id, slug, name_key, sort_order)
    values ('software-engineer','software-engineer','prepkit.registries.roles.software-engineer',10)
  `;
  await source`
    insert into prepkit_difficulty_levels (id, slug, name_key, sort_order)
    values ('medium','medium','prepkit.registries.difficultyLevels.medium',20)
  `;
  await source`
    insert into prepkit_listing_types (id, slug, name_key, sort_order)
    values ('resource','resource','prepkit.registries.listingTypes.resource',10)
  `;
  await source`
    insert into prepkit_licenses
      (id,spdx_id,display_name,license_url,attribution_template,share_alike,embeddable,notice_text)
    values
      ('mit','MIT','MIT License','https://spdx.org/licenses/MIT.html',
       '{work} by {creator}. Licensed under MIT; preserve the complete copyright and permission notice.',
       false,true,'Preserve the complete MIT copyright and permission notice.')
  `;
  await source`
    insert into prepkit_source_repositories
      (id,repository_url,owner_name,default_branch,license_id,classification,
       sync_cadence,last_verified_license_commit,notes)
    values
      ('tech-interview-handbook','https://github.com/yangshun/tech-interview-handbook',
       'yangshun/tech-interview-handbook','main','mit','EMBED_WITH_ATTRIBUTION',
       'at-every-sync','e1d28e8886c0b6ff3e50da991ce0e895134ddc59',
       'Synthetic prompt 03 migration fixture source.')
  `;
  await source`
    insert into prepkit_listings
      (slug,title,description,url,type,difficulty,price_model,content_mode,
       source_repo,source_commit,license,last_synced,
       attribution,editorial,editorial_search,updated_at)
    values
      ('p03-upgrade','Prompt 03 migration fixture',
       'A deterministic row restored into the disposable upgrade clone.',
       'https://example.invalid/p03-upgrade','resource','medium','free','derived',
       'tech-interview-handbook','e1d28e8886c0b6ff3e50da991ce0e895134ddc59','mit',${FIXED},
       ${source.json({
         sourceUrl: "https://example.invalid/p03-upgrade",
         party: "Synthetic fixture",
         notice: "Test data only.",
         licenseSnapshotHash: "c".repeat(64),
         acquisitionMethod: "github-api",
         contentHash: "a".repeat(64),
         modificationNote: "Created for prompt 03.",
         section: "directory",
       })},
       ${source.json(validEditorial)},'deterministic editorial search',${FIXED})
  `;
  const [roadmap] = await source<{ id: string }[]>`
    insert into prepkit_roadmaps
      (slug,title,description,role_id,origin,status,updated_at)
    values
      ('p03-upgrade-roadmap','Prompt 03 pre-upgrade roadmap',
       'A restored roadmap whose node receives nullable advice columns.',
       'software-engineer','original','pending',${FIXED})
    returning id
  `;
  await source`
    insert into prepkit_roadmap_nodes
      (roadmap_id,title,position,direct_answer,created_at)
    values
      (${roadmap!.id},'Restored root',0,'Start with the restored fixture.',${FIXED})
  `;
  await source`
    update prepkit_roadmaps set status='approved' where id=${roadmap!.id}
  `;
  beforeUpgrade = await snapshot(source);
  await source.end({ timeout: 5 });

  await admin.unsafe(
    `CREATE DATABASE "${UPGRADE_DATABASE}" TEMPLATE "${SOURCE_DATABASE}"`,
  );
  sql = postgres(databaseUrl(UPGRADE_DATABASE), {
    max: 4,
    prepare: false,
    onnotice: () => {},
  });
  for (const file of migrationFiles().filter((file) => file >= "0028_"))
    await applyMigration(sql, file);
  db = drizzle(sql, { schema });
}, 120_000);

afterAll(async () => {
  await sql?.end({ timeout: 5 });
  if (admin) {
    await admin.unsafe(
      `DROP DATABASE IF EXISTS "${UPGRADE_DATABASE}" WITH (FORCE)`,
    );
    await admin.unsafe(
      `DROP DATABASE IF EXISTS "${SOURCE_DATABASE}" WITH (FORCE)`,
    );
    await admin.end({ timeout: 5 });
  }
}, 30_000);

describe.sequential(
  "prompt 02 migration, registry, and value-field contract",
  () => {
    it("upgrades a restored pre-0028 clone without changing rows or hashes", async () => {
      expect(await snapshot(sql)).toEqual(beforeUpgrade);
      const [node] = await sql<
        { learningOutcome: string | null; effortHours: number | null }[]
      >`
      select learning_outcome as "learningOutcome", effort_hours as "effortHours"
      from prepkit_roadmap_nodes where title='Restored root'
    `;
      expect(node).toEqual({ learningOutcome: null, effortHours: null });
    });

    it.each([
      [
        "missing locale",
        { ...validEditorial, locales: { ...localeCopy, ja: undefined } },
        "search",
      ],
      ["empty evidence", { ...validEditorial, evidence: [] }, "search"],
      ["non-array evidence", { ...validEditorial, evidence: {} }, "search"],
      ["wrong version", { ...validEditorial, version: 2 }, "search"],
      ["empty search document", validEditorial, ""],
    ])("rejects editorial with %s", async (_label, editorial, search) => {
      await expect(
        sql.begin(async (tx) => {
          await tx`
          update prepkit_listings
          set editorial=${JSON.stringify(editorial)}::jsonb, editorial_search=${search}
          where slug='p03-upgrade'
        `;
        }),
      ).rejects.toThrow(/prepkit_listings_editorial_check/);
    });

    it("rejects invalid roadmap advice and accepts the documented boundaries", async () => {
      for (const [column, value] of [
        ["learning_outcome", "short"],
        ["effort_hours", 0],
        ["effort_hours", 401],
      ] as const)
        await expect(
          sql.unsafe(
            `update prepkit_roadmap_nodes set ${column} = $1 where title='Restored root'`,
            [value],
          ),
        ).rejects.toThrow(/prepkit_roadmap_nodes_value_check/);
      await expect(
        sql`
        update prepkit_roadmap_nodes
        set learning_outcome='Explain the restored migration outcome.', effort_hours=400
        where title='Restored root'
      `,
      ).resolves.toBeDefined();
      await sql`
      update prepkit_roadmap_nodes
      set learning_outcome=null, effort_hours=null
      where title='Restored root'
    `;
    });

    it("fresh-seeds registries, records a version bump, preserves ids and slugs, and replays without timestamps changing", async () => {
      const before = await sql<{ id: string; slug: string }[]>`
      select id, slug from prepkit_roles order by id
    `;
      await sql`
      insert into prepkit_registry_seed_versions (seed_name,version,applied_at)
      values ('prepkit-registries','previous-version',${FIXED})
      on conflict (seed_name) do update
      set version=excluded.version, applied_at=excluded.applied_at
    `;
      const firstOutput = runSeeder("scripts/seed-prepkit-registries.mjs");
      const [version] = await sql<{ version: string; appliedAt: Date }[]>`
      select version, applied_at as "appliedAt"
      from prepkit_registry_seed_versions where seed_name='prepkit-registries'
    `;
      expect(firstOutput).toContain(REGISTRY_SEED_VERSION);
      expect(version?.version).toBe(REGISTRY_SEED_VERSION);
      expect(new Date(String(version?.appliedAt)).toISOString()).not.toBe(
        FIXED,
      );
      expect(
        await sql`select id,slug from prepkit_roles where id='software-engineer'`,
      ).toEqual(before);
      expect(
        await sql`select id,slug from prepkit_roles where id='security-engineer'`,
      ).toEqual([{ id: "security-engineer", slug: "security-engineer" }]);
      expect(
        await sql`select id,slug from prepkit_topics where id='security'`,
      ).toEqual([{ id: "security", slug: "security" }]);

      for (const table of [
        "prepkit_roles",
        "prepkit_topics",
        "prepkit_categories",
        "prepkit_languages",
        "prepkit_difficulty_levels",
        "prepkit_listing_types",
        "prepkit_question_patterns",
        "prepkit_licenses",
        "prepkit_source_repositories",
      ])
        await sql.unsafe(`update ${table} set updated_at=$1`, [FIXED]);
      await sql`
      update prepkit_registry_seed_versions set applied_at=${FIXED}
      where seed_name='prepkit-registries'
    `;
      const stableBefore = await sql`
      select
        (select md5(string_agg(row_to_json(r)::text,',' order by id)) from prepkit_roles r) as roles,
        (select md5(string_agg(row_to_json(t)::text,',' order by id)) from prepkit_topics t) as topics,
        (select applied_at from prepkit_registry_seed_versions where seed_name='prepkit-registries') as applied
    `;
      expect(runSeeder("scripts/seed-prepkit-registries.mjs")).toBe(
        firstOutput,
      );
      const stableAfter = await sql`
      select
        (select md5(string_agg(row_to_json(r)::text,',' order by id)) from prepkit_roles r) as roles,
        (select md5(string_agg(row_to_json(t)::text,',' order by id)) from prepkit_topics t) as topics,
        (select applied_at from prepkit_registry_seed_versions where seed_name='prepkit-registries') as applied
    `;
      expect(stableAfter).toEqual(stableBefore);
    });

    it("seeds per-stage company citations and replays without changing version or updated time", async () => {
      runSeeder("scripts/seed-prepkit-company-policies.mjs");
      const first = await sql<
        { slug: string; version: number; updatedAt: Date; process: unknown }[]
      >`
      select slug,version,updated_at as "updatedAt",interview_process as process
      from prepkit_companies order by slug
    `;
      expect(first.length).toBeGreaterThan(0);
      expect(
        first.every((company) =>
          (company.process as Array<Record<string, unknown>>).every(
            (round) =>
              typeof round.sourceUrl === "string" &&
              typeof round.sourcePublishedAt === "string",
          ),
        ),
      ).toBe(true);
      await sql`update prepkit_companies set updated_at=${FIXED}`;
      const beforeReplay = await sql`
      select slug,version,updated_at as "updatedAt",interview_process as process
      from prepkit_companies order by slug
    `;
      runSeeder("scripts/seed-prepkit-company-policies.mjs");
      expect(
        await sql`
      select slug,version,updated_at as "updatedAt",interview_process as process
      from prepkit_companies order by slug
    `,
      ).toEqual(beforeReplay);
    });

    it("round-trips roadmap advice through the audited writer, admin read, and public read while unknowns stay null", async () => {
      const learningOutcome = "Explain the threat model for one small service.";
      await db.insert(schema.users).values({
        id: ADMIN_ID,
        email: "prompt-03-admin@example.invalid",
        emailVerified: true,
      });
      await db
        .insert(schema.memberRoles)
        .values({ userId: ADMIN_ID, role: "admin" });
      const data = {
        slug: "p03-audited-roadmap",
        title: "Prompt 03 audited roadmap",
        description: "A deterministic roadmap for advice field round trips.",
        roleId: "security-engineer",
        topicId: "security",
        status: "approved" as const,
        nodes: [
          {
            key: "root",
            parentKey: null,
            title: "Root",
            directAnswer: "Start with the reviewed security fundamentals.",
            learningOutcome,
            effortHours: 6,
            position: 0,
            resources: [],
          },
          {
            key: "child",
            parentKey: "root",
            title: "Unreviewed child",
            directAnswer: "Continue only after the root is understood.",
            position: 0,
            resources: [],
          },
        ],
      };
      const created = await writeRoadmap(db, {
        action: "create",
        actorId: ADMIN_ID,
        idempotencyKey: "p03-roadmap-create",
        reason: "Prompt 02 value-field round-trip test",
        data,
      });
      if (created.version === undefined)
        throw new Error("roadmap create did not return a version");
      const firstAdmin = await editableRoadmap(created.id);
      const rootId = firstAdmin.nodes.find((node) => node.title === "Root")!.id;
      const outcomeLocales = {
        es: "Explica el resultado revisado de esta etapa.",
        fr: "Explique le résultat validé de cette étape.",
        de: "Erkläre das geprüfte Lernziel dieses Schritts.",
        ar: "اشرح نتيجة التعلم التي تمت مراجعتها لهذه الخطوة.",
        ru: "Объясните проверенную учебную цель этого шага.",
        zh: "说明这个步骤经过审核的学习目标。",
        ja: "この手順で確認済みの学習目標を説明する。",
      };
      await db
        .update(schema.roadmapNodes)
        .set({ learningOutcomeLocales: outcomeLocales })
        .where(eq(schema.roadmapNodes.id, rootId));
      expect(firstAdmin.nodes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            learningOutcome,
            effortHours: 6,
          }),
          expect.objectContaining({
            title: "Unreviewed child",
            learningOutcome: null,
            effortHours: null,
          }),
        ]),
      );
      const publicRead = await roadmapBySlug(db, data.slug);
      expect(publicRead.root).toMatchObject({
        learningOutcome,
        effortHours: 6,
        children: [
          expect.objectContaining({ learningOutcome: null, effortHours: null }),
        ],
      });

      const nodes = firstAdmin.nodes.map((node) => ({
        id: node.id,
        key: node.id,
        parentKey: node.parentId,
        title: node.title,
        directAnswer: node.directAnswer,
        position: node.position,
        resources: [],
      }));
      await writeRoadmap(db, {
        action: "update",
        actorId: ADMIN_ID,
        idempotencyKey: "p03-roadmap-keep",
        reason: "Omitted advice must keep stored values",
        id: created.id,
        version: created.version,
        data: { ...data, nodes },
      });
      const kept = await editableRoadmap(created.id);
      expect(kept.nodes.find((node) => node.title === "Root")).toMatchObject({
        learningOutcome,
        effortHours: 6,
      });
      expect(
        (
          await db
            .select({ locales: schema.roadmapNodes.learningOutcomeLocales })
            .from(schema.roadmapNodes)
            .where(eq(schema.roadmapNodes.id, rootId))
        )[0]?.locales,
      ).toEqual(outcomeLocales);
      await writeRoadmap(db, {
        action: "update",
        actorId: ADMIN_ID,
        idempotencyKey: "p03-roadmap-change-outcome",
        reason: "Changed English advice must clear stored translations",
        id: created.id,
        version: created.version + 1,
        data: {
          ...data,
          nodes: kept.nodes.map((node) => ({
            id: node.id,
            key: node.id,
            parentKey: node.parentId,
            title: node.title,
            directAnswer: node.directAnswer,
            ...(node.title === "Root"
              ? { learningOutcome: "Explain a changed reviewed outcome." }
              : {}),
            position: node.position,
            resources: [],
          })),
        },
      });
      expect(
        (
          await db
            .select({ locales: schema.roadmapNodes.learningOutcomeLocales })
            .from(schema.roadmapNodes)
            .where(eq(schema.roadmapNodes.id, rootId))
        )[0]?.locales,
      ).toBeNull();
      await db
        .update(schema.roadmapNodes)
        .set({ learningOutcomeLocales: outcomeLocales })
        .where(eq(schema.roadmapNodes.id, rootId));
      await writeRoadmap(db, {
        action: "update",
        actorId: ADMIN_ID,
        idempotencyKey: "p03-roadmap-clear",
        reason: "Explicit null advice must clear stored values",
        id: created.id,
        version: created.version + 2,
        data: {
          ...data,
          nodes: kept.nodes.map((node) => ({
            id: node.id,
            key: node.id,
            parentKey: node.parentId,
            title: node.title,
            directAnswer: node.directAnswer,
            ...(node.title === "Root"
              ? { learningOutcome: null, effortHours: null }
              : {}),
            position: node.position,
            resources: [],
          })),
        },
      });
      expect(
        (await editableRoadmap(created.id)).nodes.find(
          (node) => node.title === "Root",
        ),
      ).toMatchObject({ learningOutcome: null, effortHours: null });
      expect(
        (
          await db
            .select({ locales: schema.roadmapNodes.learningOutcomeLocales })
            .from(schema.roadmapNodes)
            .where(eq(schema.roadmapNodes.id, rootId))
        )[0]?.locales,
      ).toBeNull();
      expect(await db.select().from(schema.editorialAuditEvents)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            aggregate: "roadmap",
            entityId: created.id,
          }),
        ]),
      );
    });
  },
);
