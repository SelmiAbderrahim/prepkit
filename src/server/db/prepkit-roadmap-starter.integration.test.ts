// @vitest-environment node
import { execFileSync } from "node:child_process";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import * as schema from "@/server/db/schema";
import { roadmapBySlug, roadmapIndex } from "@/server/prepkit/roadmaps";
import { applyTestSchema } from "@/test/db-schema";

import { applyRoadmapStarter } from "../../../scripts/prepkit-seed/roadmap-starter";

/**
 * Prompt 68 database contract for starter tracks: the seeder flags exactly
 * the listed steps of a PrepKit-written roadmap, clears its other nodes,
 * never touches an unlisted roadmap, refuses a non-step and a derived row,
 * needs an admin actor, and replays as a no-op without a new audit row. The
 * read model exposes the flag and the index counts starter steps and hours.
 */
const databaseUrl = process.env.TEST_DATABASE_URL;
const ADMIN = "68100000-0000-4000-8000-000000000001";
const MEMBER = "68100000-0000-4000-8000-000000000002";
const COMMIT = "c".repeat(40);

let sql: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle<typeof schema>>;

const definitionNode = (
  key: string,
  parentKey: string | null,
  position: number,
  title: string,
) => ({
  key,
  parentKey,
  title,
  directAnswer: `About ${title}.`,
  position,
  effortHours: 2,
  targets: [
    { kind: "listing", slug: `p68-${key}-one` },
    { kind: "listing", slug: `p68-${key}-two` },
  ],
});
const roadmapDefinition = (slug: string, origin: "original" | "derived") => ({
  slug,
  title: `Synthetic ${slug}`,
  description: "Synthetic roadmap for the starter contract.",
  roleId: "backend-engineer",
  topicId: null,
  origin,
  ...(origin === "derived"
    ? {
        provenance: {
          sourceId: "tech-interview-handbook",
          sourceCommit: COMMIT,
          sourcePath: "synthetic/path.json",
          license: "mit",
          modificationNote: "Synthetic derived roadmap for tests only.",
          collection: { listMembership: "synthetic", size: 3 },
        },
        selection: { mode: "all-targets" },
      }
    : { selection: { mode: "minimum-nodes", minimumResolvedNodes: 1 } }),
  nodes: [
    definitionNode("root", null, 0, "Root"),
    definitionNode("a", "root", 0, "Step A"),
    definitionNode("b", "root", 1, "Step B"),
    definitionNode("section", "root", 2, "Section"),
    definitionNode("c", "section", 0, "Step C"),
    definitionNode("d", "section", 1, "Step D"),
    definitionNode("e", "root", 3, "Step E"),
    definitionNode("f", "root", 4, "Step F"),
  ],
});
const definitions = {
  version: 1,
  reviewedAt: "2026-12-13T00:00:00.000Z",
  roadmaps: [
    roadmapDefinition("p68-starter", "original"),
    roadmapDefinition("p68-untouched", "original"),
    roadmapDefinition("p68-missing", "original"),
  ],
};
const starter = (steps: string[], slug = "p68-starter") => ({
  version: 1,
  reviewedAt: "2026-12-13T00:00:00.000Z",
  roadmaps: [{ slug, steps }],
});

/** Insert a roadmap whose stored tree matches `roadmapDefinition`. */
async function storeRoadmap(slug: string, origin: "original" | "derived") {
  const [roadmap] = await db
    .insert(schema.roadmaps)
    .values({
      slug,
      title: `Synthetic ${slug}`,
      description: "Synthetic roadmap for the starter contract.",
      roleId: "backend-engineer",
      origin,
      status: "pending",
      ...(origin === "derived"
        ? {
            sourceRepo: "tech-interview-handbook",
            sourceCommit: COMMIT,
            license: "mit",
            lastSynced: new Date("2026-12-13T00:00:00.000Z"),
            attribution: {
              sourceUrl: "https://example.invalid/source",
              party: "Synthetic Publisher",
              notice: "Synthetic attribution notice.",
              licenseSnapshotHash: "a".repeat(64),
              acquisitionMethod: "git",
              contentHash: "b".repeat(64),
              modificationNote: "Adapted for deterministic testing.",
              section: "directory",
            } as never,
          }
        : {}),
    })
    .returning();
  if (!roadmap) throw new Error("roadmap fixture missing");
  const ids: Record<string, string> = {};
  for (const node of roadmapDefinition(slug, origin).nodes) {
    const [row] = await db
      .insert(schema.roadmapNodes)
      .values({
        roadmapId: roadmap.id,
        parentId: node.parentKey ? ids[node.parentKey] : null,
        title: node.title,
        position: node.position,
        directAnswer: node.directAnswer,
        effortHours: 2,
      })
      .returning({ id: schema.roadmapNodes.id });
    ids[node.key] = row?.id as string;
  }
  await db
    .update(schema.roadmaps)
    .set({ status: "approved" })
    .where(eq(schema.roadmaps.id, roadmap.id));
  return { roadmap, ids };
}

const flagged = async (roadmapId: string) =>
  (
    await sql<{ title: string }[]>`
      select title from prepkit_roadmap_nodes
      where roadmap_id = ${roadmapId} and starter order by title`
  ).map((row) => row.title);
const audits = async () =>
  Number(
    (
      await sql<{ n: number }[]>`
        select count(*)::int as n from prepkit_editorial_audit_events
        where aggregate = 'roadmap_starter'`
    )[0]?.n,
  );

let main: Awaited<ReturnType<typeof storeRoadmap>>;
let untouched: Awaited<ReturnType<typeof storeRoadmap>>;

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
      (${ADMIN}, 'p68-starter-admin@example.invalid', true, 'user'),
      (${MEMBER}, 'p68-starter-member@example.invalid', true, 'user')`;
  await sql`insert into prepkit_member_roles (user_id, role) values (${ADMIN}, 'admin')`;
  main = await storeRoadmap("p68-starter", "original");
  untouched = await storeRoadmap("p68-untouched", "original");
  // Someone else's flag on an unlisted roadmap must survive every run.
  await db
    .update(schema.roadmapNodes)
    .set({ starter: true })
    .where(eq(schema.roadmapNodes.id, untouched.ids.a as string));
}, 60_000);

afterAll(async () => {
  await sql?.end({ timeout: 5 });
});

describe.sequential("prompt 68 starter seed and read model", () => {
  it("needs an admin actor", async () => {
    await expect(
      applyRoadmapStarter(db, MEMBER, starter(["a", "b", "c"]), definitions),
    ).rejects.toThrow("roadmap-starter-admin-required");
    expect(await flagged(main.roadmap.id)).toEqual([]);
  });

  it("refuses an invalid file before writing anything", async () => {
    await expect(
      applyRoadmapStarter(
        db,
        ADMIN,
        starter(["a", "section", "c"]),
        definitions,
      ),
    ).rejects.toThrow(
      /^roadmap-starter-invalid\nnot-a-step:p68-starter:section$/,
    );
    expect(await audits()).toBe(0);
  });

  it("dry-runs, applies, replays as a no-op and leaves unlisted roadmaps alone", async () => {
    const dry = await applyRoadmapStarter(
      db,
      ADMIN,
      starter(["a", "c", "e"]),
      definitions,
      { dryRun: true },
    );
    expect(dry).toEqual({
      dryRun: true,
      roadmaps: [{ slug: "p68-starter", outcome: "applied", steps: 3 }],
    });
    expect(await flagged(main.roadmap.id)).toEqual([]);
    expect(await audits()).toBe(0);

    const applied = await applyRoadmapStarter(
      db,
      ADMIN,
      starter(["a", "c", "e"]),
      definitions,
    );
    expect(applied.roadmaps[0]).toMatchObject({ outcome: "applied" });
    expect(await flagged(main.roadmap.id)).toEqual([
      "Step A",
      "Step C",
      "Step E",
    ]);
    expect(await audits()).toBe(1);

    const replay = await applyRoadmapStarter(
      db,
      ADMIN,
      starter(["a", "c", "e"]),
      definitions,
    );
    expect(replay.roadmaps[0]).toMatchObject({ outcome: "unchanged" });
    expect(await audits()).toBe(1);
    expect(await flagged(untouched.roadmap.id)).toEqual(["Step A"]);
  });

  it("clears steps a new pick drops and records one more audit row", async () => {
    const changed = await applyRoadmapStarter(
      db,
      ADMIN,
      starter(["b", "d", "f"]),
      definitions,
    );
    expect(changed.roadmaps[0]).toMatchObject({ outcome: "applied" });
    expect(await flagged(main.roadmap.id)).toEqual([
      "Step B",
      "Step D",
      "Step F",
    ]);
    expect(await audits()).toBe(2);
    expect(await flagged(untouched.roadmap.id)).toEqual(["Step A"]);
  });

  it("skips a missing roadmap and a drifted tree", async () => {
    const missing = await applyRoadmapStarter(
      db,
      ADMIN,
      starter(["a", "b", "c"], "p68-missing"),
      definitions,
    );
    expect(missing.roadmaps[0]).toMatchObject({ outcome: "skipped-missing" });
    await db
      .update(schema.roadmapNodes)
      .set({ title: "Renamed by an editor" })
      .where(eq(schema.roadmapNodes.id, untouched.ids.b as string));
    const drift = await applyRoadmapStarter(
      db,
      ADMIN,
      starter(["a", "c", "e"], "p68-untouched"),
      definitions,
    );
    expect(drift.roadmaps[0]).toMatchObject({ outcome: "skipped-drift" });
    expect(await flagged(untouched.roadmap.id)).toEqual(["Step A"]);
  });

  it("refuses a stored row that is not PrepKit-written", async () => {
    const derived = await storeRoadmap("p68-derived-row", "derived");
    const mismatch = {
      ...definitions,
      roadmaps: [roadmapDefinition("p68-derived-row", "original")],
    };
    await expect(
      applyRoadmapStarter(
        db,
        ADMIN,
        starter(["a", "b", "c"], "p68-derived-row"),
        mismatch,
      ),
    ).rejects.toThrow(/^roadmap-starter-not-original\np68-derived-row$/);
    expect(await flagged(derived.roadmap.id)).toEqual([]);
  });

  it("exposes the flag on nodes and starter counts and hours in the index", async () => {
    const detail = await roadmapBySlug(db, "p68-starter");
    const titles = (node: typeof detail.root): string[] => [
      ...(node.starter ? [node.title] : []),
      ...node.children.flatMap(titles),
    ];
    expect(titles(detail.root)).toEqual(["Step B", "Step D", "Step F"]);
    const rows = await roadmapIndex(db, { limit: 50 });
    const row = rows.find((item) => item.slug === "p68-starter");
    // Six steps of 2 hours; three starter steps.
    expect(row).toMatchObject({
      stepCount: 6,
      starterStepCount: 3,
      stepEffortHours: 12,
      starterEffortHours: 6,
    });
    const derived = rows.find((item) => item.slug === "p68-derived-row");
    expect(derived).toMatchObject({
      starterStepCount: 0,
      starterEffortHours: null,
    });
    // A flag on a derived row never reaches the public read model.
    await sql`update prepkit_roadmap_nodes set starter = true
      where roadmap_id = ${derived?.id as string}`;
    const derivedDetail = await roadmapBySlug(db, "p68-derived-row");
    expect(titles(derivedDetail.root)).toEqual([]);
    expect(
      (await roadmapIndex(db, { limit: 50 })).find(
        (item) => item.slug === "p68-derived-row",
      ),
    ).toMatchObject({ starterStepCount: 0 });
  });
});
