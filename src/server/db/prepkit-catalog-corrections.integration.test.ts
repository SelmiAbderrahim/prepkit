/** @vitest-environment node */
import { execFileSync } from "node:child_process";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import * as schema from "@/server/db/schema";
import {
  DIFFICULTY_CORRECTION_REASON,
  applyCatalogCorrections,
  planCatalogCorrections,
} from "@/server/prepkit/catalog-corrections";
import { runSourceSync } from "@/server/prepkit/ingestion";
import { createRecordedFetcher } from "@/server/prepkit/ingestion-fetch";
import { applyTestSchema } from "@/test/db-schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const actorId = "ab000000-0000-4000-8000-0000000000c2";
const recordings = createRecordedFetcher("quality/ingestion-recordings");
let connection: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle<typeof schema>>;

const provenance = () =>
  db.execute<{ digest: string }>(sql`
    select md5(string_agg(concat_ws('|', id, source_repo, source_commit, license,
      last_synced, attribution::text, title, description, url, type, price_model,
      status, slug, taxonomy_text), ',' order by id)) as digest
    from prepkit_listings`);

beforeAll(async () => {
  if (!databaseUrl) throw new Error("TEST_DATABASE_URL is required");
  connection = postgres(databaseUrl, {
    prepare: false,
    max: 2,
    onnotice: () => {},
  });
  await applyTestSchema(connection);
  execFileSync(process.execPath, ["scripts/seed-prepkit-registries.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
  db = drizzle(connection, { schema });
  await db.insert(schema.users).values({
    id: actorId,
    name: "Synthetic catalog administrator",
    email: "corrections@example.invalid",
    emailVerified: true,
  });
  await db
    .insert(schema.memberRoles)
    .values({ userId: actorId, role: "admin" });
  for (const sourceId of [
    "system-design-primer",
    "data-engineering-roadmap",
  ] as const) {
    const outcome = await runSourceSync(db, {
      sourceId,
      trigger: "cli",
      fetcher: recordings,
    });
    expect(outcome.status).toBe("succeeded");
  }
}, 60_000);

afterAll(async () => {
  await connection?.end();
});

describe.sequential("prompt 62 catalog corrections", () => {
  it("imports new repository listings as unknown and roadmaps with the source role", async () => {
    const rows = await db
      .select({ difficulty: schema.listings.difficulty })
      .from(schema.listings);
    expect(rows.length).toBeGreaterThan(2);
    expect(new Set(rows.map((r) => r.difficulty))).toEqual(
      new Set(["unknown"]),
    );
    const roadmaps = await db
      .select({ roleId: schema.roadmaps.roleId })
      .from(schema.roadmaps);
    expect(roadmaps.map((r) => r.roleId)).toEqual([
      "data-engineer",
      "data-engineer",
    ]);
    expect(await planCatalogCorrections(db)).toMatchObject({
      difficulty: [],
      roadmaps: [],
    });
  });

  it("corrects legacy importer defaults, skips possible editor edits, and is idempotent", async () => {
    // Reproduce the pre-prompt-62 state: the importer wrote "medium" and the
    // data-engineering roadmaps carried the software-engineer role.
    await db.execute(
      sql`update prepkit_listings set difficulty = 'medium' where content_mode = 'derived'`,
    );
    await db.execute(
      sql`update prepkit_roadmaps set role_id = 'software-engineer' where source_repo = 'data-engineering-roadmap'`,
    );
    const [edited, pipeline] = await db
      .select({ id: schema.listings.id, slug: schema.listings.slug })
      .from(schema.listings)
      .orderBy(schema.listings.slug)
      .limit(2);
    if (!edited || !pipeline) throw new Error("fixture listings missing");
    // A free-text reason may be an editor choosing the level: keep it.
    await db.insert(schema.listingAuditEvents).values([
      {
        listingId: edited.id,
        actorUserId: actorId,
        idempotencyKey: "fixture-editor",
        requestHash: "fixture",
        reason: "Editor set the level after reading the guide",
        fromStatus: "pending",
        toStatus: "pending",
        version: 2,
      },
      {
        listingId: pipeline.id,
        actorUserId: actorId,
        idempotencyKey: "fixture-pipeline",
        requestHash: "fixture",
        reason: "operator bulk approval 2026-10-01",
        fromStatus: "pending",
        toStatus: "pending",
        version: 2,
      },
    ]);
    const total = (await db.select().from(schema.listings)).length;
    const before = await provenance();

    const dryRun = await applyCatalogCorrections(db, {
      actorId,
      dryRun: true,
    });
    expect(dryRun.applied).toEqual({ difficulty: 0, roadmaps: 0 });
    expect(dryRun.plan.difficulty).toHaveLength(total - 1);
    expect(dryRun.plan.difficulty.map((r) => r.slug)).toContain(pipeline.slug);
    expect(dryRun.plan.difficultySkipped.map((r) => r.slug)).toEqual([
      edited.slug,
    ]);
    expect(dryRun.plan.roadmaps.map((r) => [r.from, r.to])).toEqual([
      ["software-engineer", "data-engineer"],
      ["software-engineer", "data-engineer"],
    ]);
    const [unchanged] = await db
      .select({ value: sql<number>`count(*)::int` })
      .from(schema.listings)
      .where(eq(schema.listings.difficulty, "medium"));
    expect(unchanged?.value).toBe(total);

    const applied = await applyCatalogCorrections(db, {
      actorId,
      dryRun: false,
    });
    expect(applied.applied).toEqual({ difficulty: total - 1, roadmaps: 2 });
    expect(applied.conflicts).toEqual([]);
    const levels = await db
      .select({
        slug: schema.listings.slug,
        difficulty: schema.listings.difficulty,
      })
      .from(schema.listings);
    for (const row of levels)
      expect(row.difficulty).toBe(
        row.slug === edited.slug ? "medium" : "unknown",
      );
    // Provenance, attribution, licensed text and taxonomy are untouched.
    expect(await provenance()).toEqual(before);
    const audits = await db
      .select()
      .from(schema.listingAuditEvents)
      .where(
        and(
          eq(schema.listingAuditEvents.reason, DIFFICULTY_CORRECTION_REASON),
          eq(schema.listingAuditEvents.actorUserId, actorId),
        ),
      );
    expect(audits).toHaveLength(total - 1);
    const roadmaps = await db
      .select({ roleId: schema.roadmaps.roleId })
      .from(schema.roadmaps);
    expect(roadmaps.map((r) => r.roleId)).toEqual([
      "data-engineer",
      "data-engineer",
    ]);
    const roleAudits = await db
      .select()
      .from(schema.editorialAuditEvents)
      .where(eq(schema.editorialAuditEvents.aggregate, "roadmap"));
    expect(roleAudits).toHaveLength(2);

    const again = await applyCatalogCorrections(db, {
      actorId,
      dryRun: false,
    });
    expect(again.applied).toEqual({ difficulty: 0, roadmaps: 0 });
    expect(again.plan.difficulty).toEqual([]);
    expect(again.plan.roadmaps).toEqual([]);
  });
});
