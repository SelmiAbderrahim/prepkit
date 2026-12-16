// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import * as schema from "@/server/db/schema";
import { progressSummaries } from "@/server/prepkit/account";
import {
  MEMBER_ROADMAP_LISTING_LIMIT,
  RoadmapError,
  listFavorites,
  listMemberRoadmapListings,
  mergeGuestState,
  readProgress,
  roadmapBySlug,
  roadmapIndex,
  searchRoadmaps,
  setFavorite,
  setMemberRoadmapListing,
  setNodeComplete,
} from "@/server/prepkit/roadmaps";
import { applyTestSchema } from "@/test/db-schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const USERS = {
  member: "18000000-0000-4000-8000-000000000010",
  other: "18000000-0000-4000-8000-000000000011",
  second: "18000000-0000-4000-8000-000000000012",
  third: "18000000-0000-4000-8000-000000000013",
} as const;

let sql: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle<typeof schema>>;
const outcomeLocales = {
  es: "Explica el resultado revisado de esta etapa.",
  fr: "Explique le résultat validé de cette étape.",
  de: "Erkläre das geprüfte Lernziel dieses Schritts.",
  ar: "اشرح نتيجة التعلم التي تمت مراجعتها لهذه الخطوة.",
  ru: "Объясните проверенную учебную цель этого шага.",
  zh: "说明这个步骤经过审核的学习目标。",
  ja: "この手順で確認済みの学習目標を説明する。",
};

async function originalRoadmap(slug: string, nodeCount = 3) {
  const [roadmap] = await db
    .insert(schema.roadmaps)
    .values({
      slug,
      title: `Synthetic ${slug}`,
      description: "Original deterministic roadmap fixture.",
      roleId: "backend-engineer",
      topicId: "arrays",
      origin: "original",
      status: "pending",
    })
    .returning();
  if (!roadmap) throw new Error("roadmap fixture missing");
  const [root] = await db
    .insert(schema.roadmapNodes)
    .values({
      roadmapId: roadmap.id,
      title: "Root",
      position: 0,
      directAnswer: "Start here.",
    })
    .returning();
  if (!root) throw new Error("root fixture missing");
  // Prompt 64 P0-3: the root is the roadmap's introduction, not a step, so
  // `nodeCount` is the number of trackable steps under it.
  const nodes: (typeof root)[] = [];
  for (let index = 1; index <= nodeCount; index++) {
    const [node] = await db
      .insert(schema.roadmapNodes)
      .values({
        roadmapId: roadmap.id,
        parentId: root.id,
        title: `Child ${index}`,
        position: index,
        directAnswer: `Synthetic answer ${index}.`,
      })
      .returning();
    if (!node) throw new Error("child fixture missing");
    nodes.push(node);
  }
  await db
    .update(schema.roadmaps)
    .set({ status: "approved" })
    .where(eq(schema.roadmaps.id, roadmap.id));
  return { roadmap: { ...roadmap, status: "approved" }, root, nodes };
}

beforeAll(async () => {
  if (!databaseUrl) {
    throw new Error(
      "TEST_DATABASE_URL is required for PrepKit roadmap integration tests",
    );
  }
  sql = postgres(databaseUrl, { max: 20, prepare: false });
  await applyTestSchema(sql);
  execFileSync(process.execPath, ["scripts/seed-prepkit-registries.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
  db = drizzle(sql, { schema });
  await sql`
    insert into users (id, email, email_verified, role) values
      (${USERS.member}, 'roadmap-member@example.invalid', true, 'user'),
      (${USERS.other}, 'roadmap-other@example.invalid', true, 'user'),
      (${USERS.second}, 'roadmap-second@example.invalid', true, 'user'),
      (${USERS.third}, 'roadmap-third@example.invalid', true, 'user')
  `;
}, 30_000);

afterAll(async () => {
  await sql?.end({ timeout: 5 });
});

describe.sequential("PrepKit roadmap database and service contract", () => {
  it("replays all migration constraints, triggers, and page indexes", async () => {
    const migration = readFileSync(
      "drizzle/0012_prepkit_roadmaps_progress_favorites.sql",
      "utf8",
    );
    for (const fragment of [
      "prepkit_roadmap_nodes_single_root_uniq",
      "prepkit_validate_roadmap_rights",
      "prepkit_assert_roadmap_tree",
      "prepkit_validate_progress_nodes",
      "prepkit_validate_favorite_target",
      "prepkit_member_retention_audit_append_only",
    ]) {
      expect(migration).toContain(fragment);
    }
    const indexes = await sql<{ indexname: string }[]>`
      select indexname from pg_indexes
      where tablename in ('prepkit_roadmaps','prepkit_roadmap_nodes','prepkit_favorites')
    `;
    expect(indexes.map((row) => row.indexname)).toEqual(
      expect.arrayContaining([
        "prepkit_roadmaps_role_status_idx",
        "prepkit_roadmaps_topic_status_idx",
        "prepkit_roadmap_nodes_sibling_position_uniq",
        "prepkit_favorites_dashboard_idx",
      ]),
    );
  });

  it("accepts original and permissive derived roadmaps but rejects link-only and blocked sources", async () => {
    const attribution = {
      sourceUrl: "https://example.invalid/source",
      party: "Synthetic Publisher",
      notice: "Synthetic attribution notice.",
      licenseSnapshotHash: "a".repeat(64),
      acquisitionMethod: "git",
      contentHash: "b".repeat(64),
      modificationNote: "Adapted for deterministic testing.",
      section: "directory",
    };
    await expect(
      db.insert(schema.roadmaps).values({
        slug: "permissive-derived",
        title: "Permissive derived",
        description: "Synthetic derived fixture.",
        roleId: "backend-engineer",
        origin: "derived",
        sourceRepo: "tech-interview-handbook",
        sourceCommit: "c".repeat(40),
        license: "mit",
        lastSynced: new Date("2026-09-25T12:00:00.000Z"),
        attribution: attribution as never,
      }),
    ).resolves.toBeDefined();
    for (const [slug, sourceRepo, license] of [
      ["link-only-roadmap", "developer-roadmap", "non-redistributable"],
      ["blocked-roadmap", "ai-engineering-field-guide", "non-redistributable"],
      ["neetcode-roadmap", "neetcode-150-blind-75", "non-redistributable"],
    ] as const) {
      await expect(
        db.insert(schema.roadmaps).values({
          slug,
          title: slug,
          description: "Must be rejected.",
          roleId: "backend-engineer",
          origin: "derived",
          sourceRepo,
          sourceCommit: "c".repeat(40),
          license,
          lastSynced: new Date("2026-09-25T12:00:00.000Z"),
          attribution: attribution as never,
        }),
      ).rejects.toThrow();
    }
  });

  it("enforces one root, connected acyclic parents, and unique sibling ordering", async () => {
    const { roadmap, root, nodes } = await originalRoadmap("tree-invariants");
    await expect(
      db.insert(schema.roadmapNodes).values({
        roadmapId: roadmap.id,
        title: "Second root",
        position: 1,
        directAnswer: "Invalid.",
      }),
    ).rejects.toThrow();
    await expect(
      db.insert(schema.roadmapNodes).values({
        roadmapId: roadmap.id,
        parentId: root.id,
        title: "Duplicate order",
        position: 1,
        directAnswer: "Invalid.",
      }),
    ).rejects.toThrow();
    await expect(
      sql.begin(async (tx) => {
        await tx`update prepkit_roadmap_nodes set parent_id=${nodes[2]!.id} where id=${root.id}`;
      }),
    ).rejects.toThrow(/cycle|exactly one root/);
    const other = await originalRoadmap("tree-other");
    await expect(
      sql.begin(async (tx) => {
        await tx`update prepkit_roadmap_nodes set parent_id=${other.root.id} where id=${nodes[1]!.id}`;
      }),
    ).rejects.toThrow(/same roadmap/);
  });

  it("rejects incomplete, extra, short, and orphaned outcome locale maps", async () => {
    const { nodes } = await originalRoadmap("outcome-locale-constraints");
    const target = nodes[0]!.id;
    const setLocales = (learningOutcome: string | null, value: unknown) =>
      sql`update prepkit_roadmap_nodes
          set learning_outcome=${learningOutcome}, learning_outcome_locales=${JSON.stringify(value)}::jsonb
          where id=${target}`;
    await expect(setLocales(null, outcomeLocales)).rejects.toThrow();
    await expect(
      setLocales("A reviewed English outcome for this node.", {
        ...outcomeLocales,
        ja: undefined,
      }),
    ).rejects.toThrow();
    await expect(
      setLocales("A reviewed English outcome for this node.", {
        ...outcomeLocales,
        extra: "Unexpected locale value.",
      }),
    ).rejects.toThrow();
    await expect(
      setLocales("A reviewed English outcome for this node.", {
        ...outcomeLocales,
        es: "short",
      }),
    ).rejects.toThrow();
    await expect(
      setLocales("A reviewed English outcome for this node.", outcomeLocales),
    ).resolves.toBeDefined();
  });

  it("returns the ordered public tree and bounded role/topic page indexes", async () => {
    const { roadmap, root } = await originalRoadmap("public-roadmap", 2);
    await db
      .update(schema.roadmapNodes)
      .set({
        learningOutcome: "Explain the reviewed public learning outcome.",
        learningOutcomeLocales: outcomeLocales,
        effortHours: 3,
      })
      .where(eq(schema.roadmapNodes.id, root.id));
    await db.insert(schema.roadmapNodeResources).values({
      nodeId: root.id,
      resourceType: "external_link",
      externalUrl: "https://roadmap.sh/backend",
      externalTitle: "roadmap.sh backend overview",
      position: 0,
      attribution: {
        sourceUrl: "https://roadmap.sh/backend",
        party: "roadmap.sh",
        notice: "Link only; no content reproduced.",
      },
    });
    const resourceRows = await db
      .insert(schema.listings)
      .values(
        ["approved", "pending"].map((status) => ({
          slug: `public-roadmap-${status}-listing`,
          title: `${status} roadmap listing`,
          description: "Synthetic resource visibility fixture.",
          url: `https://example.invalid/public-roadmap-${status}`,
          type: "resource" as const,
          difficulty: "medium" as const,
          priceModel: "free" as const,
          contentMode: "original" as const,
          sourceRepo: "tech-interview-handbook",
          license: "mit",
          attribution: {
            sourceUrl: "https://example.invalid/source",
            party: "Synthetic Publisher",
            notice: "Synthetic fixture notice.",
            licenseSnapshotHash: null,
            acquisitionMethod: "manual" as const,
            contentHash: null,
            modificationNote: "Created for deterministic testing.",
            section: "directory" as const,
          },
        })),
      )
      .returning({ id: schema.listings.id, slug: schema.listings.slug });
    const approved = resourceRows.find((row) => row.slug.includes("approved"))!;
    await db
      .update(schema.listings)
      .set({ status: "approved" })
      .where(eq(schema.listings.id, approved.id));
    await db.insert(schema.roadmapNodeResources).values(
      resourceRows.map((row, index) => ({
        nodeId: root.id,
        resourceType: "listing",
        listingId: row.id,
        position: index + 1,
      })),
    );
    await db
      .insert(schema.questionPatterns)
      .values({
        id: "p11-public-resource",
        slug: "p11-public-resource",
        // Unique: the registry seed owns the base pattern name keys.
        nameKey: "prepkit.questionPatterns.p11-public-resource",
        sortOrder: 11,
        publishedAt: new Date("2026-10-05T00:00:00.000Z"),
      })
      .onConflictDoNothing();
    const questionRows = await db
      .insert(schema.questions)
      .values(
        ["approved", "pending"].map((status) => ({
          slug: `public-roadmap-${status}-question`,
          title: `${status} roadmap question`,
          body: "Synthetic question visibility fixture.",
          topicId: "arrays",
          patternId: "p11-public-resource",
          difficulty: "medium",
          externalUrl: `https://example.invalid/public-roadmap-${status}-question`,
          source: "Synthetic fixture",
          license: "mit",
          sourceRepo: "tech-interview-handbook",
          sourceCommit: "1".repeat(40),
          lastSynced: new Date("2026-10-05T00:00:00.000Z"),
          attribution: {
            sourceUrl: "https://example.invalid/question-source",
            party: "Synthetic Publisher",
            notice: "Synthetic fixture notice.",
            licenseSnapshotHash: null,
            acquisitionMethod: "manual" as const,
            contentHash: null,
            modificationNote: "Created for deterministic testing.",
            section: "directory" as const,
          },
        })),
      )
      .returning({ id: schema.questions.id, slug: schema.questions.slug });
    const approvedQuestion = questionRows.find((row) =>
      row.slug.includes("approved"),
    )!;
    await db
      .update(schema.questions)
      .set({ status: "approved" })
      .where(eq(schema.questions.id, approvedQuestion.id));
    await db.insert(schema.roadmapNodeResources).values(
      questionRows.map((row, index) => ({
        nodeId: root.id,
        resourceType: "question",
        questionId: row.id,
        position: index + 3,
      })),
    );
    const detail = await roadmapBySlug(db, "public-roadmap");
    expect(detail.root.children.map((node) => node.position)).toEqual([1, 2]);
    expect(detail.root.resources[0]).toMatchObject({
      resourceType: "external_link",
      url: "https://roadmap.sh/backend",
    });
    expect(detail.root.resources.map((resource) => resource.title)).toEqual([
      "roadmap.sh backend overview",
      "approved roadmap listing",
      "approved roadmap question",
    ]);
    expect(detail.root).toMatchObject({
      learningOutcome: "Explain the reviewed public learning outcome.",
      learningOutcomeLocales: outcomeLocales,
      effortHours: 3,
    });
    expect(
      (await roadmapIndex(db, { roleId: "backend-engineer", limit: 1 }))[0],
    ).toBeDefined();
    expect(
      (await roadmapIndex(db, { topicId: "arrays", limit: 500 })).some(
        (item) => item.id === roadmap.id,
      ),
    ).toBe(true);
    expect((await roadmapIndex(db, {})).length).toBeGreaterThan(0);
    await expect(roadmapBySlug(db, "missing-roadmap")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("keeps favorites unique, retry-safe, concurrent, and scoped to one member", async () => {
    const { roadmap } = await originalRoadmap("favorite-roadmap");
    const second = await originalRoadmap("favorite-roadmap-second");
    await Promise.all(
      Array.from({ length: 12 }, () =>
        setFavorite(db, USERS.member, {
          targetType: "roadmap",
          targetId: roadmap.id,
          favorite: true,
        }),
      ),
    );
    expect(
      (
        await listFavorites(db, USERS.member, {
          targetType: "roadmap",
          limit: 1,
        })
      ).items,
    ).toHaveLength(1);
    expect(
      (
        await listFavorites(db, USERS.other, {
          targetType: "roadmap",
          limit: 10,
        })
      ).items,
    ).toHaveLength(0);
    await setFavorite(db, USERS.other, {
      targetType: "roadmap",
      targetId: roadmap.id,
      favorite: true,
    });
    await setFavorite(db, USERS.member, {
      targetType: "roadmap",
      targetId: roadmap.id,
      favorite: false,
    });
    await setFavorite(db, USERS.member, {
      targetType: "roadmap",
      targetId: roadmap.id,
      favorite: true,
    });
    await setFavorite(db, USERS.member, {
      targetType: "roadmap",
      targetId: second.roadmap.id,
      favorite: true,
    });
    const firstPage = await listFavorites(db, USERS.member, {
      targetType: "roadmap",
      limit: 1,
    });
    expect(firstPage.nextCursor).not.toBeNull();
    const secondPage = await listFavorites(db, USERS.member, {
      targetType: "roadmap",
      limit: 1,
      cursor: firstPage.nextCursor!,
    });
    expect(secondPage.items).toHaveLength(1);
    expect(secondPage.items[0]?.targetId).not.toBe(
      firstPage.items[0]?.targetId,
    );
    await expect(
      listFavorites(db, USERS.member, {
        targetType: "roadmap",
        limit: 1,
        cursor: { createdAt: "not-a-date", targetId: roadmap.id },
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(
      (
        await listFavorites(db, USERS.other, {
          targetType: "roadmap",
          limit: 10,
        })
      ).items,
    ).toHaveLength(1);
    await expect(
      setFavorite(db, USERS.member, {
        targetType: "roadmap",
        targetId: USERS.member,
        favorite: true,
      }),
    ).rejects.toBeInstanceOf(RoadmapError);

    // Prompt 58 (D40, from prompt 17): a saved item whose target was retired
    // can still be removed, cannot be saved again, and removal stays scoped
    // to the member and safe to repeat.
    await sql`update prepkit_roadmaps set status='retired' where id=${second.roadmap.id}`;
    await expect(
      setFavorite(db, USERS.other, {
        targetType: "roadmap",
        targetId: second.roadmap.id,
        favorite: true,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const saved = () =>
      sql<{ user_id: string }[]>`
        select user_id from prepkit_favorites where target_id=${second.roadmap.id}`;
    expect(await saved()).toEqual([{ user_id: USERS.member }]);
    await expect(
      setFavorite(db, USERS.other, {
        targetType: "roadmap",
        targetId: second.roadmap.id,
        favorite: false,
      }),
    ).resolves.toEqual({ favorite: false });
    expect(await saved()).toHaveLength(1);
    for (const _ of [1, 2])
      await expect(
        setFavorite(db, USERS.member, {
          targetType: "roadmap",
          targetId: second.roadmap.id,
          favorite: false,
        }),
      ).resolves.toEqual({ favorite: false });
    expect(await saved()).toHaveLength(0);
  });

  it("enforces optimistic versions and tracks any number of steps", async () => {
    const { roadmap, nodes } = await originalRoadmap("versions-roadmap", 27);
    expect(
      await setNodeComplete(db, USERS.other, {
        roadmapId: roadmap.id,
        nodeId: nodes[0]!.id,
        completed: false,
        expectedVersion: 0,
        requestId: "unchanged-empty-progress",
      }),
    ).toBeNull();
    let memberVersion = 0;
    for (const [index, node] of nodes.entries()) {
      const progress = await setNodeComplete(db, USERS.member, {
        roadmapId: roadmap.id,
        nodeId: node.id,
        completed: true,
        expectedVersion: memberVersion,
        requestId: `version-${index}`,
      });
      memberVersion = progress!.version;
    }
    await expect(
      setNodeComplete(db, USERS.member, {
        roadmapId: roadmap.id,
        nodeId: USERS.member,
        completed: true,
        expectedVersion: memberVersion,
        requestId: "missing-node",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const unchanged = await setNodeComplete(db, USERS.member, {
      roadmapId: roadmap.id,
      nodeId: nodes[0]!.id,
      completed: true,
      expectedVersion: memberVersion,
      requestId: "unchanged-complete",
    });
    expect(unchanged?.version).toBe(memberVersion);
    const unmarked = await setNodeComplete(db, USERS.member, {
      roadmapId: roadmap.id,
      nodeId: nodes[0]!.id,
      completed: false,
      expectedVersion: memberVersion,
      requestId: "unmark-node",
    });
    const restored = await setNodeComplete(db, USERS.member, {
      roadmapId: roadmap.id,
      nodeId: nodes[0]!.id,
      completed: true,
      expectedVersion: unmarked!.version,
      requestId: "remark-node",
    });
    memberVersion = restored!.version;
    await expect(
      setNodeComplete(db, USERS.member, {
        roadmapId: roadmap.id,
        nodeId: nodes[0]!.id,
        completed: false,
        expectedVersion: 0,
        requestId: "stale-version",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      (await readProgress(db, USERS.member, roadmap.id))[0]?.completedNodeIds,
    ).toHaveLength(27);
    expect(await readProgress(db, USERS.other, roadmap.id)).toHaveLength(0);
    expect((await readProgress(db, USERS.member)).length).toBeGreaterThan(0);
  }, 15_000);

  it("merges by union without deletion and replays without duplicates or extra audits", async () => {
    const { roadmap, nodes } = await originalRoadmap("merge-roadmap", 4);
    await setFavorite(db, USERS.third, {
      targetType: "roadmap",
      targetId: roadmap.id,
      favorite: true,
    });
    await setNodeComplete(db, USERS.third, {
      roadmapId: roadmap.id,
      nodeId: nodes[0]!.id,
      completed: true,
      expectedVersion: 0,
      requestId: "server-progress",
    });
    const state = {
      version: 1 as const,
      favorites: [
        { targetType: "roadmap" as const, targetId: roadmap.id },
        { targetType: "roadmap" as const, targetId: roadmap.id },
      ],
      progress: [
        {
          roadmapId: roadmap.id,
          completedNodeIds: [nodes[1]!.id, nodes[1]!.id],
        },
        { roadmapId: roadmap.id, completedNodeIds: [nodes[2]!.id] },
      ],
    };
    const first = await mergeGuestState(db, USERS.third, state, "merge-union");
    const replay = await mergeGuestState(db, USERS.third, state, "merge-union");
    expect(first).toMatchObject({
      favoritesAccepted: 1,
      progressNodesAdded: 2,
    });
    expect(replay).toMatchObject(first);
    expect(
      (await readProgress(db, USERS.third, roadmap.id))[0]?.completedNodeIds,
    ).toEqual(
      expect.arrayContaining([nodes[0]!.id, nodes[1]!.id, nodes[2]!.id]),
    );
    expect(
      (
        await listFavorites(db, USERS.third, {
          targetType: "roadmap",
          limit: 10,
        })
      ).items,
    ).toHaveLength(1);
    const [audit] = await sql<{ count: number }[]>`
      select count(*)::int as count from prepkit_member_retention_audit_events
      where user_id=${USERS.third} and event_type='guest_merge' and request_id='merge-union'
    `;
    expect(audit?.count).toBe(1);
    const noChange = await mergeGuestState(
      db,
      USERS.third,
      state,
      "merge-same-union-new-request",
    );
    expect(noChange.progressNodesAdded).toBe(0);
    const fresh = await originalRoadmap("merge-new-row", 2);
    const empty = await originalRoadmap("merge-empty-row", 1);
    const inserted = await mergeGuestState(
      db,
      USERS.other,
      {
        version: 1,
        favorites: [],
        progress: [
          { roadmapId: empty.roadmap.id, completedNodeIds: [] },
          {
            roadmapId: fresh.roadmap.id,
            completedNodeIds: [fresh.nodes[0]!.id],
          },
        ],
      },
      "merge-new-progress-row",
    );
    expect(inserted.progressNodesAdded).toBe(1);
    await expect(
      mergeGuestState(
        db,
        USERS.other,
        {
          version: 1,
          favorites: [],
          progress: [
            { roadmapId: roadmap.id, completedNodeIds: [USERS.member] },
          ],
        },
        "merge-invalid-node",
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      mergeGuestState(
        db,
        USERS.third,
        { ...state, progress: [] },
        "merge-union",
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("rejects invalid progress arrays and keeps retention audit evidence append-only", async () => {
    const first = await originalRoadmap("progress-owner-one");
    const second = await originalRoadmap("progress-owner-two");
    await expect(
      db.insert(schema.roadmapProgress).values({
        userId: USERS.member,
        roadmapId: first.roadmap.id,
        completedNodeIds: [second.nodes[0]!.id],
      }),
    ).rejects.toThrow();
    await expect(
      db.insert(schema.roadmapProgress).values({
        userId: USERS.member,
        roadmapId: first.roadmap.id,
        completedNodeIds: [first.nodes[0]!.id, first.nodes[0]!.id],
      }),
    ).rejects.toThrow();
    await expect(
      sql`delete from prepkit_member_retention_audit_events where user_id=${USERS.other}`,
    ).rejects.toThrow(/append-only/);
  });

  it("finds approved roadmaps by text and by the roadmap kind word, with node counts (prompt 61 P1.6)", async () => {
    // Audit A26: a "roadmap" query found no roadmap because roadmaps were
    // never searchable. Pending and retired rows stay invisible.
    const pending = await originalRoadmap("search-pending-kafka", 2);
    await db
      .update(schema.roadmaps)
      .set({ status: "pending" })
      .where(eq(schema.roadmaps.id, pending.roadmap.id));
    const retired = await originalRoadmap("search-retired-kafka", 2);
    await db
      .update(schema.roadmaps)
      .set({ status: "retired" })
      .where(eq(schema.roadmaps.id, retired.roadmap.id));
    const live = await originalRoadmap("search-live-kafka", 4);
    await db
      .update(schema.roadmaps)
      .set({
        title: "Kafka streaming roadmap",
        description: "Event streams, partitions, and consumer groups.",
        roleId: "data-engineer",
        topicId: "databases",
      })
      .where(eq(schema.roadmaps.id, live.roadmap.id));

    const byText = await searchRoadmaps(db, { query: "kafka" });
    expect(byText.items.map((item) => item.slug)).toEqual([
      "search-live-kafka",
    ]);
    // Four steps plus the introduction root (prompt 64 P0-3).
    expect(byText.items[0]).toMatchObject({
      nodeCount: 5,
      stepCount: 4,
      origin: "original",
    });
    expect(byText.total).toBe(1);

    const kindWord = await searchRoadmaps(db, { query: "roadmap" });
    const approvedCount = (await roadmapIndex(db, { limit: 100 })).length;
    expect(kindWord.total).toBe(approvedCount);
    expect(kindWord.items.map((item) => item.slug)).not.toEqual(
      expect.arrayContaining(["search-pending-kafka", "search-retired-kafka"]),
    );
    const kindOnly = await searchRoadmaps(db, { query: "" });
    expect(kindOnly.total).toBe(approvedCount);
    // The kind word is dropped, the rest of the query still narrows.
    expect(
      (await searchRoadmaps(db, { query: "Kafka roadmaps" })).items.map(
        (item) => item.slug,
      ),
    ).toEqual(["search-live-kafka"]);
    // Prompt 65: a recognized subject ("FDE", a variant job title) also
    // finds a roadmap on that topic whose text never spells the alias; the
    // other terms still narrow.
    const subject = await originalRoadmap("search-subject-fde", 2);
    await db
      .update(schema.roadmaps)
      .set({
        title: "Customer delivery path",
        description: "Scoping, integration and deployment practice.",
        roleId: "forward-deployed-engineer",
        topicId: "forward-deployed-engineering",
      })
      .where(eq(schema.roadmaps.id, subject.roadmap.id));
    for (const query of ["FDE", "forward deployed software engineer"])
      expect(
        (await searchRoadmaps(db, { query })).items.map((item) => item.slug),
      ).toContain("search-subject-fde");
    expect(
      (await searchRoadmaps(db, { query: "FDE kafka" })).items.map(
        (item) => item.slug,
      ),
    ).toEqual([]);
    expect(
      (await searchRoadmaps(db, { query: "fde integration" })).items.map(
        (item) => item.slug,
      ),
    ).toEqual(["search-subject-fde"]);
    // A restored pre-guard row from a permanently link-only source has no
    // public page, so search must not offer it either.
    const restored = await originalRoadmap("search-linkonly-kafka", 2);
    await sql`update prepkit_roadmaps set status = 'approved', title = 'Kafka link-only roadmap' where id = ${restored.roadmap.id}`;
    await sql`alter table prepkit_roadmaps disable trigger prepkit_roadmaps_rights_guard`;
    try {
      await sql`update prepkit_roadmaps
        set origin = 'derived', source_repo = 'developer-roadmap',
            source_commit = ${"4".repeat(40)}, license = 'non-redistributable',
            last_synced = now()
        where id = ${restored.roadmap.id}`;
    } finally {
      await sql`alter table prepkit_roadmaps enable trigger prepkit_roadmaps_rights_guard`;
    }
    expect(
      (await searchRoadmaps(db, { query: "kafka" })).items.map(
        (item) => item.slug,
      ),
    ).toEqual(["search-live-kafka"]);
    await db
      .delete(schema.roadmaps)
      .where(eq(schema.roadmaps.id, restored.roadmap.id));
    // LIKE metacharacters are literal, not wildcards.
    expect((await searchRoadmaps(db, { query: "%" })).total).toBe(0);
    expect(
      (
        await searchRoadmaps(db, {
          query: "kafka",
          roleId: "backend-engineer",
        })
      ).total,
    ).toBe(0);
    expect(
      (
        await searchRoadmaps(db, {
          query: "",
          roleId: "data-engineer",
          topicId: "databases",
          limit: 1,
        })
      ).items,
    ).toHaveLength(1);
    const indexed = (await roadmapIndex(db, { limit: 100 })).find(
      (item) => item.id === live.roadmap.id,
    );
    expect(indexed?.nodeCount).toBe(5);
    expect(indexed?.stepCount).toBe(4);
  });

  describe.sequential("tracking across roadmaps (prompt 61 P1.7)", () => {
    let next = 100;
    async function member() {
      const id = `18000000-0000-4000-8000-${String(next++).padStart(12, "0")}`;
      await sql`insert into users (id, email, email_verified, role)
        values (${id}, ${`roadmap-tracking-${id}@example.invalid`}, true, 'user')`;
      return id;
    }
    async function complete(
      userId: string,
      roadmapId: string,
      nodeIds: string[],
      label: string,
    ) {
      let version =
        (await readProgress(db, userId, roadmapId))[0]?.version ?? 0;
      for (const [index, nodeId] of nodeIds.entries()) {
        const saved = await setNodeComplete(db, userId, {
          roadmapId,
          nodeId,
          completed: true,
          expectedVersion: version,
          requestId: `${label}-${index}`,
        });
        version = saved!.version;
      }
      return version;
    }
    it("ticks only real steps and can clear older intro and section ids (prompt 64 P0-3)", async () => {
      const userId = await member();
      const { roadmap, root, nodes } = await originalRoadmap("p64-steps", 2);
      // nodes[0] becomes a section heading once a step sits under it.
      const [nested] = await db
        .insert(schema.roadmapNodes)
        .values({
          roadmapId: roadmap.id,
          parentId: nodes[0]!.id,
          title: "Nested step",
          position: 1,
          directAnswer: "A step inside a section.",
        })
        .returning();
      for (const nodeId of [root.id, nodes[0]!.id])
        await expect(
          setNodeComplete(db, userId, {
            roadmapId: roadmap.id,
            nodeId,
            completed: true,
            expectedVersion: 0,
            requestId: `p64-non-step-${nodeId}`,
          }),
        ).rejects.toMatchObject({ code: "NOT_FOUND" });
      // A row written before steps were defined still lists the intro and
      // the section. They stay stored until the row is next written.
      await db.insert(schema.roadmapProgress).values({
        userId,
        roadmapId: roadmap.id,
        completedNodeIds: [root.id, nodes[0]!.id].sort(),
      });
      // Clearing a legacy non-step id still works.
      const cleared = await setNodeComplete(db, userId, {
        roadmapId: roadmap.id,
        nodeId: root.id,
        completed: false,
        expectedVersion: 1,
        requestId: "p64-clear-intro",
      });
      expect(cleared?.completedNodeIds).toEqual([nodes[0]!.id]);
      const ticked = await setNodeComplete(db, userId, {
        roadmapId: roadmap.id,
        nodeId: nested!.id,
        completed: true,
        expectedVersion: cleared!.version,
        requestId: "p64-nested-step",
      });
      expect(ticked?.completedNodeIds).toContain(nested!.id);
    });

    it("drops intro and section ids from a guest merge (prompt 64 P0-3)", async () => {
      const userId = await member();
      const { roadmap, root, nodes } = await originalRoadmap("p64-merge", 2);
      await db.insert(schema.roadmapNodes).values({
        roadmapId: roadmap.id,
        parentId: nodes[0]!.id,
        title: "Nested merge step",
        position: 1,
        directAnswer: "A step inside a section.",
      });
      const merged = await mergeGuestState(
        db,
        userId,
        {
          version: 1,
          favorites: [],
          progress: [
            {
              roadmapId: roadmap.id,
              completedNodeIds: [root.id, nodes[0]!.id, nodes[1]!.id],
            },
          ],
        },
        "p64-merge-steps",
      );
      expect(merged.progressNodesAdded).toBe(1);
      expect(
        (await readProgress(db, userId, roadmap.id))[0]?.completedNodeIds,
      ).toEqual([nodes[1]!.id]);
    });

    it("serializes repeated parallel writes of one node to a single change", async () => {
      const userId = await member();
      const { roadmap, nodes } = await originalRoadmap("cap-repeat", 3);
      const attempts = await Promise.allSettled(
        Array.from({ length: 5 }, (_, index) =>
          setNodeComplete(db, userId, {
            roadmapId: roadmap.id,
            nodeId: nodes[1]!.id,
            completed: true,
            expectedVersion: 0,
            requestId: `repeat-${index}`,
          }),
        ),
      );
      expect(attempts.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      for (const attempt of attempts.filter((r) => r.status === "rejected"))
        expect((attempt as PromiseRejectedResult).reason).toMatchObject({
          code: "CONFLICT",
        });
      const [row] = await readProgress(db, userId, roadmap.id);
      expect(row).toMatchObject({
        version: 1,
        completedNodeIds: [nodes[1]!.id],
      });
    }, 30_000);

    const setStatus = (roadmapId: string, status: string) =>
      db
        .update(schema.roadmaps)
        .set({ status })
        .where(eq(schema.roadmaps.id, roadmapId));

    it("keeps a retired roadmap's progress stored and readable, but not editable (owner decision D3)", async () => {
      const userId = await member();
      const retired = await originalRoadmap("cap-retired-a", 20);
      await complete(
        userId,
        retired.roadmap.id,
        retired.nodes.map((node) => node.id),
        "retired-a",
      );
      await setStatus(retired.roadmap.id, "retired");
      // Stored and readable: the retired row keeps every completed step.
      const [stored] = await readProgress(db, userId, retired.roadmap.id);
      expect(stored?.completedNodeIds).toHaveLength(20);
      await expect(progressSummaries(db, userId)).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            roadmapId: retired.roadmap.id,
            available: false,
            completed: 20,
          }),
        ]),
      );
      // Steps on a retired roadmap still cannot be edited from its page.
      await expect(
        setNodeComplete(db, userId, {
          roadmapId: retired.roadmap.id,
          nodeId: retired.nodes[1]!.id,
          completed: false,
          expectedVersion: stored!.version,
          requestId: "retired-uncheck",
        }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(
        (await readProgress(db, userId, retired.roadmap.id))[0]
          ?.completedNodeIds,
      ).toHaveLength(20);
    }, 60_000);

    it("drops completed nodes that were deleted from an approved tree on the next write", async () => {
      const userId = await member();
      const { roadmap, nodes } = await originalRoadmap("cap-deleted", 6);
      const version = await complete(
        userId,
        roadmap.id,
        nodes.slice(0, 4).map((node) => node.id),
        "deleted",
      );
      // A rebuild outside the editor (for example an ingestion sync that
      // drops an upstream node) can delete nodes without touching progress.
      const removed = [nodes[3]!.id, nodes[2]!.id];
      await sql`delete from prepkit_roadmap_nodes where id = any(${removed}::uuid[])`;
      const first = await setNodeComplete(db, userId, {
        roadmapId: roadmap.id,
        nodeId: nodes[4]!.id,
        completed: true,
        expectedVersion: version,
        requestId: "deleted-add-1",
      });
      // The dangling ids are dropped on the next write of that row.
      expect(first?.completedNodeIds).toHaveLength(3);
      expect(first?.completedNodeIds).not.toContain(removed[0]);
    }, 60_000);
  });

  it("keeps member-added roadmap resources owned, idempotent and apart from the curated tree (prompt 61 P3.12)", async () => {
    const { roadmap, nodes } = await originalRoadmap("member-added-roadmap", 3);
    await db
      .update(schema.roadmaps)
      .set({ status: "approved" })
      .where(eq(schema.roadmaps.id, roadmap.id));
    const pending = await originalRoadmap("member-added-pending", 2);
    await db
      .update(schema.roadmaps)
      .set({ status: "retired" })
      .where(eq(schema.roadmaps.id, pending.roadmap.id));
    const listingRows = await db
      .insert(schema.listings)
      .values(
        ["approved", "pending"].map((status) => ({
          slug: `member-added-${status}`,
          title: `Member added ${status}`,
          description: "Synthetic member addition fixture.",
          url: `https://example.invalid/member-added-${status}`,
          type: "resource" as const,
          difficulty: "medium" as const,
          priceModel: "free" as const,
          contentMode: "original" as const,
          sourceRepo: "tech-interview-handbook",
          license: "mit",
          attribution: {
            sourceUrl: "https://example.invalid/source",
            party: "Synthetic Publisher",
            notice: "Synthetic fixture notice.",
            licenseSnapshotHash: null,
            acquisitionMethod: "manual" as const,
            contentHash: null,
            modificationNote: "Created for deterministic testing.",
            section: "directory" as const,
          },
        })),
      )
      .returning({ id: schema.listings.id, slug: schema.listings.slug });
    const approved = listingRows.find((row) => row.slug.endsWith("approved"))!;
    const unapproved = listingRows.find((row) => row.slug.endsWith("pending"))!;
    await db
      .update(schema.listings)
      .set({ status: "approved" })
      .where(eq(schema.listings.id, approved.id));
    const treeBefore =
      await sql`select id, parent_id, position from prepkit_roadmap_nodes where roadmap_id = ${roadmap.id} order by position`;

    const add = (
      userId: string,
      listingId = approved.id,
      roadmapId = roadmap.id,
    ) =>
      setMemberRoadmapListing(db, userId, {
        roadmapId,
        listingId,
        added: true,
      });
    // Concurrent retries store one row.
    await Promise.all([
      add(USERS.member),
      add(USERS.member),
      add(USERS.member),
    ]);
    const mine = await listMemberRoadmapListings(db, USERS.member, {
      roadmapId: roadmap.id,
    });
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0]).toMatchObject({
      listingSlug: "member-added-approved",
      roadmapSlug: "member-added-roadmap",
      available: true,
    });
    // Unapproved targets fail closed; nothing is written.
    await expect(add(USERS.member, unapproved.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      add(USERS.member, approved.id, pending.roadmap.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Another member sees none of it and can hold their own copy.
    expect(
      (await listMemberRoadmapListings(db, USERS.other, {})).items,
    ).toEqual([]);
    await add(USERS.other);
    expect(
      (await listMemberRoadmapListings(db, USERS.member, {})).items,
    ).toHaveLength(1);
    // The curated tree and node progress are untouched; no step is tracked.
    const treeAfter =
      await sql`select id, parent_id, position from prepkit_roadmap_nodes where roadmap_id = ${roadmap.id} order by position`;
    expect(treeAfter).toEqual(treeBefore);
    expect(nodes).toHaveLength(3);
    const [progress] =
      await sql`select count(*)::int as n from prepkit_roadmap_progress where user_id = ${USERS.member} and roadmap_id = ${roadmap.id}`;
    expect(progress?.n).toBe(0);
    // A retired listing stays visible to its owner and can still be removed.
    await db
      .update(schema.listings)
      .set({ status: "retired" })
      .where(eq(schema.listings.id, approved.id));
    expect(
      (
        await listMemberRoadmapListings(db, USERS.member, {
          listingId: approved.id,
        })
      ).items[0]?.available,
    ).toBe(false);
    for (let i = 0; i < 2; i++)
      await expect(
        setMemberRoadmapListing(db, USERS.member, {
          roadmapId: roadmap.id,
          listingId: approved.id,
          added: false,
        }),
      ).resolves.toEqual({ added: false });
    expect(
      (await listMemberRoadmapListings(db, USERS.member, {})).items,
    ).toEqual([]);
    expect(MEMBER_ROADMAP_LISTING_LIMIT).toBe(100);
    await sql`delete from prepkit_member_roadmap_listings where user_id = ${USERS.other}`;
  });
});
