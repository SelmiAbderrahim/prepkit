import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import {
  INGESTION_SOURCES,
  type IngestionSourceId,
  sourceFileUrl,
  stableUuid,
} from "../../src/lib/prepkit/ingestion";
import type { RoadmapEditorNode } from "../../src/lib/prepkit/roadmap-editor";
import {
  type RoadmapSeedDefinition,
  type RoadmapSeedResolution,
  carryForwardIssues,
  definitionRevision,
  listingTargetSlugs,
  resolveRoadmapSeed,
  resolveRoadmapTargets,
  validateRoadmapSeed,
} from "../../src/lib/prepkit/roadmap-seed";
import type { DB } from "../../src/server/db/client";
import * as schema from "../../src/server/db/schema";
import { writeRoadmap } from "../../src/server/prepkit/roadmap-editor";

/**
 * Prompt 61 (P1.5): apply reviewed roadmap seed definitions. Targets resolve
 * by slug against approved rows at apply time; unresolved targets are skipped
 * and reported. 3x prompt 10 versions the definitions: a roadmap the seeder
 * created at an older revision, and that no editor changed since, gains the
 * new revision's node values (outcome, translations, effort, extra
 * resources) without any change to its tree, node ids, titles or answers.
 * Every other existing slug is left alone, so a repeat run is a no-op.
 * Everything runs in one transaction; `dryRun` rolls it back after the
 * report is built.
 */
const sha256 = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
const gitBlobSha = (value: Buffer) =>
  createHash("sha1")
    .update(Buffer.concat([Buffer.from(`blob ${value.length}\0`), value]))
    .digest("hex");

const recordingManifest = z.object({
  sourceId: z.string(),
  commit: z.string(),
  tree: z.array(z.object({ path: z.string(), sha: z.string() }).passthrough()),
});
const grindGroups = z.record(
  z.string(),
  z.array(z.object({ slug: z.string() }).passthrough()),
);

export type DerivedEvidence = {
  sourceId: IngestionSourceId;
  sourceCommit: string;
  sourcePath: string;
  sourceUrl: string;
  party: string;
  licenseId: string;
  licenseText: string;
  licenseSha256: string;
  contentHash: string;
  questionSlugs: string[];
};

/**
 * Re-read the pinned, hash-verified recording behind a derived definition.
 * The commit, license and file must match the ingestion registry and the
 * recording tree, and the definition's question targets must equal the
 * collection in that file exactly (no additions, no omissions).
 */
export async function verifyDerivedProvenance(
  definition: RoadmapSeedDefinition,
  recordings: string,
): Promise<DerivedEvidence> {
  const provenance = definition.provenance;
  if (definition.origin !== "derived" || !provenance)
    throw new Error("roadmap-seed-not-derived");
  const source = INGESTION_SOURCES[provenance.sourceId as IngestionSourceId];
  if (
    !source ||
    source.pinnedCommit !== provenance.sourceCommit ||
    source.licenseId !== provenance.license ||
    !["EMBED_WITH_ATTRIBUTION", "SHARE_ALIKE_SECTION"].includes(
      source.classification,
    )
  )
    throw new Error("roadmap-seed-source-mismatch");
  const base = path.join(recordings, source.id, provenance.sourceCommit);
  const manifest = recordingManifest.parse(
    JSON.parse(await readFile(path.join(base, "manifest.json"), "utf8")),
  );
  if (
    manifest.sourceId !== source.id ||
    manifest.commit !== provenance.sourceCommit
  )
    throw new Error("roadmap-seed-recording-mismatch");
  const read = async (file: string) => {
    const bytes = await readFile(path.join(base, "files", file));
    const entry = manifest.tree.find((item) => item.path === file);
    if (!entry || entry.sha !== gitBlobSha(bytes))
      throw new Error("roadmap-seed-recording-hash");
    return bytes;
  };
  const license = await read(source.licensePath);
  if (sha256(license) !== source.licenseSha256)
    throw new Error("roadmap-seed-license-hash");
  const content = await read(provenance.sourcePath);
  if (provenance.collection.listMembership !== "grind_75")
    throw new Error("roadmap-seed-unknown-collection");
  const questionSlugs = Object.values(
    grindGroups.parse(JSON.parse(content.toString("utf8"))),
  )
    .flat()
    .map((question) => question.slug);
  const targets = definition.nodes.flatMap((node) =>
    node.targets.filter((t) => t.kind === "question").map((t) => t.slug),
  );
  const expected = [...new Set(questionSlugs)].sort();
  if (
    expected.length !== provenance.collection.size ||
    targets.length !== expected.length ||
    JSON.stringify([...new Set(targets)].sort()) !== JSON.stringify(expected)
  )
    throw new Error("roadmap-seed-collection-mismatch");
  return {
    sourceId: source.id,
    sourceCommit: provenance.sourceCommit,
    sourcePath: provenance.sourcePath,
    sourceUrl: sourceFileUrl(
      source,
      provenance.sourceCommit,
      provenance.sourcePath,
    ),
    party: source.creator,
    licenseId: source.licenseId,
    licenseText: source.requiredNotice ?? license.toString("utf8").trim(),
    licenseSha256: source.licenseSha256,
    contentHash: sha256(content),
    questionSlugs,
  };
}

export type RoadmapNodeValue = {
  /** Nodes with at least two linked approved records. */
  supportedNodes: number;
  /** Nodes recorded with weaker catalog support, by key. */
  weakNodes: string[];
};

export type RoadmapSeedUpgrade = {
  slug: string;
  outcome: "upgraded";
  id: string;
  fromRevision: number;
  toRevision: number;
  matchedNodes: number;
  /** Definition nodes that were never created; trees stay immutable. */
  notPresent: string[];
  outcomesAdded: number;
  localesAdded: number;
  effortAdded: number;
  resourcesAdded: number;
  unresolved: RoadmapSeedResolution["unresolved"];
} & RoadmapNodeValue;

export type RoadmapSeedOutcome =
  | {
      slug: string;
      outcome: "exists";
      id: string;
      status: string;
      reason: "not-seed-owned" | "edited-after-seed" | "current" | "drift";
      revision: number | null;
    }
  | ({ outcome: "created"; id: string; revision: number } & Omit<
      RoadmapSeedResolution,
      "data"
    > &
      RoadmapNodeValue)
  | ({ outcome: "skipped"; revision: number } & Omit<
      RoadmapSeedResolution,
      "data"
    >)
  | RoadmapSeedUpgrade;

async function approvedIds(
  tx: DB,
  table: typeof schema.listings | typeof schema.questions,
  slugs: string[],
) {
  if (!slugs.length) return new Map<string, string>();
  const rows = await tx
    .select({ id: table.id, slug: table.slug })
    .from(table)
    .where(and(inArray(table.slug, slugs), eq(table.status, "approved")));
  return new Map(rows.map((row) => [row.slug, row.id]));
}

const REASON = "Reviewed roadmap seed definition (prompt 61, P1.5)";
const UPGRADE_REASON =
  "Reviewed roadmap node value revision (3x prompt 10): additive only";

/**
 * Idempotency key of the write that brought a slug to a revision. Revision
 * 1 keeps the prompt 61 key so roadmaps seeded then are recognized.
 */
export const seedKey = (slug: string, revision: number) =>
  revision === 1
    ? `roadmap-seed:v1:${slug}`
    : `roadmap-seed:r${revision}:${slug}`;

type StoredNode = {
  id: string;
  parentId: string | null;
  title: string;
  position: number;
  learningOutcome: string | null;
  learningOutcomeLocales: unknown;
  effortHours: number | null;
};

/**
 * Pair definition keys with stored nodes by tree position. A child matches
 * the stored child of its matched parent with the same position and title;
 * a same-position node with another title, or a stored node no definition
 * node explains, is drift.
 */
export function matchStoredNodes(
  definition: RoadmapSeedDefinition,
  stored: readonly StoredNode[],
): { matched: Map<string, StoredNode>; notPresent: string[]; drift: boolean } {
  const matched = new Map<string, StoredNode>();
  const notPresent: string[] = [];
  let drift = false;
  const roots = stored.filter((node) => node.parentId === null);
  const root = definition.nodes.find((node) => node.parentKey === null);
  if (!root || roots.length !== 1 || roots[0]?.title !== root.title)
    return { matched, notPresent, drift: true };
  matched.set(root.key, roots[0]);
  const queue = [root.key];
  while (queue.length) {
    const key = queue.shift() as string;
    const parent = matched.get(key);
    for (const child of definition.nodes.filter((n) => n.parentKey === key)) {
      const found = parent
        ? stored.find(
            (node) =>
              node.parentId === parent.id && node.position === child.position,
          )
        : undefined;
      if (found && found.title !== child.title) drift = true;
      else if (found) matched.set(child.key, found);
      else notPresent.push(child.key);
      queue.push(child.key);
    }
  }
  if (matched.size !== stored.length) drift = true;
  return { matched, notPresent, drift };
}

function nodeValue(
  definition: RoadmapSeedDefinition,
  resources: ReadonlyMap<string, readonly unknown[]>,
  keys: Iterable<string>,
): RoadmapNodeValue {
  const present = new Set(keys);
  const nodes = definition.nodes.filter((node) => present.has(node.key));
  return {
    supportedNodes: nodes.filter(
      (node) => (resources.get(node.key) ?? []).length >= 2,
    ).length,
    weakNodes: nodes
      .filter((node) => (resources.get(node.key) ?? []).length < 2)
      .map((node) => node.key),
  };
}

async function createDerived(
  tx: DB,
  actorId: string,
  definition: RoadmapSeedDefinition,
  resolution: RoadmapSeedResolution,
  evidence: DerivedEvidence,
  now: Date,
) {
  const data = resolution.data as NonNullable<RoadmapSeedResolution["data"]>;
  const provenance = definition.provenance as NonNullable<
    RoadmapSeedDefinition["provenance"]
  >;
  const [roadmap] = await tx
    .insert(schema.roadmaps)
    .values({
      slug: data.slug,
      title: data.title,
      description: data.description,
      roleId: data.roleId,
      topicId: data.topicId,
      origin: "derived",
      sourceRepo: evidence.sourceId,
      sourceCommit: evidence.sourceCommit,
      license: evidence.licenseId,
      lastSynced: now,
      attribution: {
        sourceUrl: evidence.sourceUrl,
        party: evidence.party,
        notice: evidence.licenseText,
        licenseSnapshotHash: evidence.licenseSha256,
        acquisitionMethod: "github-api",
        contentHash: evidence.contentHash,
        modificationNote: provenance.modificationNote,
        section: "directory",
      },
      status: "approved",
    })
    .returning({ id: schema.roadmaps.id });
  if (!roadmap) throw new Error("roadmap-seed-insert-failed");
  // Parent-first insertion with deterministic node IDs.
  const idOf = (key: string) => stableUuid(roadmap.id, key);
  const pending = [...data.nodes];
  const inserted = new Set<string>();
  while (pending.length) {
    const index = pending.findIndex(
      (node) => node.parentKey === null || inserted.has(node.parentKey),
    );
    if (index < 0) throw new Error("roadmap-seed-tree");
    const [node] = pending.splice(index, 1) as [(typeof pending)[number]];
    await tx.insert(schema.roadmapNodes).values({
      id: idOf(node.key),
      roadmapId: roadmap.id,
      parentId: node.parentKey ? idOf(node.parentKey) : null,
      title: node.title,
      position: node.position,
      directAnswer: node.directAnswer,
      learningOutcome: node.learningOutcome ?? null,
      learningOutcomeLocales:
        definition.nodes.find((n) => n.key === node.key)
          ?.learningOutcomeLocales ?? null,
      effortHours: node.effortHours ?? null,
    });
    inserted.add(node.key);
    if (node.resources.length)
      await tx.insert(schema.roadmapNodeResources).values(
        node.resources.map((resource, position) =>
          resource.resourceType === "listing"
            ? {
                nodeId: idOf(node.key),
                position,
                resourceType: "listing",
                listingId: resource.listingId,
              }
            : {
                nodeId: idOf(node.key),
                position,
                resourceType: "question",
                questionId: (resource as { questionId: string }).questionId,
              },
        ),
      );
  }
  const requestHash = sha256(JSON.stringify({ definition, evidence }));
  await tx.insert(schema.editorialAuditEvents).values({
    actorUserId: actorId,
    aggregate: "roadmap",
    entityId: roadmap.id,
    action: "create",
    reason: REASON,
    idempotencyKey: sha256(seedKey(data.slug, definitionRevision(definition))),
    requestHash,
  });
  return roadmap.id;
}

async function storedNodes(tx: DB, roadmapId: string) {
  return tx
    .select({
      id: schema.roadmapNodes.id,
      parentId: schema.roadmapNodes.parentId,
      title: schema.roadmapNodes.title,
      position: schema.roadmapNodes.position,
      learningOutcome: schema.roadmapNodes.learningOutcome,
      learningOutcomeLocales: schema.roadmapNodes.learningOutcomeLocales,
      effortHours: schema.roadmapNodes.effortHours,
    })
    .from(schema.roadmapNodes)
    .where(eq(schema.roadmapNodes.roadmapId, roadmapId))
    .for("update");
}

/**
 * Seed ownership of an existing roadmap, read from its editorial audit
 * rows: the highest seed revision, or `edited` when any other write (an
 * admin edit, retirement or taxonomy change) touched it.
 */
async function seedState(
  tx: DB,
  roadmapId: string,
  definition: RoadmapSeedDefinition,
) {
  const keys = new Map<string, number>();
  for (let revision = 1; revision <= 100; revision++)
    keys.set(sha256(seedKey(definition.slug, revision)), revision);
  const events = await tx
    .select({ key: schema.editorialAuditEvents.idempotencyKey })
    .from(schema.editorialAuditEvents)
    .where(
      and(
        eq(schema.editorialAuditEvents.aggregate, "roadmap"),
        eq(schema.editorialAuditEvents.entityId, roadmapId),
      ),
    );
  const revisions = events.map((event) => keys.get(event.key));
  const seeded = revisions.filter((r): r is number => r !== undefined);
  if (!seeded.length) return { revision: null, edited: false };
  return {
    revision: Math.max(...seeded),
    edited: seeded.length !== revisions.length,
  };
}

/**
 * Additive upgrade of a seed-owned roadmap. Only empty advice fields are
 * filled (a stored outcome keeps its value; its translations are added
 * only when the English text is the reviewed one) and resources are only
 * appended. Nodes, ids, titles, answers and member progress stay as they
 * are; definition nodes that were never created are reported, not added.
 */
async function upgradeSeeded(
  tx: DB,
  actorId: string,
  definition: RoadmapSeedDefinition,
  roadmapId: string,
  fromRevision: number,
  lookup: Parameters<typeof resolveRoadmapTargets>[1],
): Promise<RoadmapSeedUpgrade | null> {
  const nodes = await storedNodes(tx, roadmapId);
  const { matched, notPresent, drift } = matchStoredNodes(definition, nodes);
  if (drift) return null;
  const { resources, unresolved } = resolveRoadmapTargets(definition, lookup);
  const linked = await tx
    .select({
      nodeId: schema.roadmapNodeResources.nodeId,
      listingId: schema.roadmapNodeResources.listingId,
      questionId: schema.roadmapNodeResources.questionId,
      position: schema.roadmapNodeResources.position,
    })
    .from(schema.roadmapNodeResources)
    .where(
      inArray(
        schema.roadmapNodeResources.nodeId,
        nodes.map((node) => node.id),
      ),
    );
  const counts = {
    outcomesAdded: 0,
    localesAdded: 0,
    effortAdded: 0,
    resourcesAdded: 0,
  };
  const linkedAfter = new Map<string, unknown[]>();
  for (const node of definition.nodes) {
    const row = matched.get(node.key);
    if (!row) continue;
    const patch: Partial<typeof schema.roadmapNodes.$inferInsert> = {};
    if (row.learningOutcome === null && node.learningOutcome) {
      patch.learningOutcome = node.learningOutcome;
      counts.outcomesAdded++;
    }
    const english = patch.learningOutcome ?? row.learningOutcome;
    if (
      row.learningOutcomeLocales === null &&
      node.learningOutcomeLocales &&
      english === node.learningOutcome
    ) {
      patch.learningOutcomeLocales = node.learningOutcomeLocales;
      counts.localesAdded++;
    }
    if (row.effortHours === null && node.effortHours) {
      patch.effortHours = node.effortHours;
      counts.effortAdded++;
    }
    if (Object.keys(patch).length)
      await tx
        .update(schema.roadmapNodes)
        .set(patch)
        .where(eq(schema.roadmapNodes.id, row.id));
    const existing = linked.filter((link) => link.nodeId === row.id);
    const present = new Set(
      existing.map((link) => link.listingId ?? link.questionId),
    );
    let position = Math.max(-1, ...existing.map((link) => link.position)) + 1;
    const additions = (resources.get(node.key) ?? []).filter(
      (resource) =>
        !present.has(
          resource.resourceType === "listing"
            ? resource.listingId
            : (resource as { questionId: string }).questionId,
        ),
    );
    for (const resource of additions)
      await tx.insert(schema.roadmapNodeResources).values(
        resource.resourceType === "listing"
          ? {
              nodeId: row.id,
              position: position++,
              resourceType: "listing",
              listingId: resource.listingId,
            }
          : {
              nodeId: row.id,
              position: position++,
              resourceType: "question",
              questionId: (resource as { questionId: string }).questionId,
            },
      );
    counts.resourcesAdded += additions.length;
    linkedAfter.set(node.key, [...existing, ...additions]);
  }
  const toRevision = definitionRevision(definition);
  const [updated] = await tx
    .update(schema.roadmaps)
    .set({
      version: sql`${schema.roadmaps.version} + 1`,
      updatedAt: new Date(),
    })
    .where(eq(schema.roadmaps.id, roadmapId))
    .returning({ version: schema.roadmaps.version });
  if (!updated) throw new Error("roadmap-seed-upgrade-failed");
  await tx.insert(schema.editorialAuditEvents).values({
    actorUserId: actorId,
    aggregate: "roadmap",
    entityId: roadmapId,
    action: "update",
    reason: UPGRADE_REASON,
    idempotencyKey: sha256(seedKey(definition.slug, toRevision)),
    requestHash: sha256(
      JSON.stringify({ definition, fromRevision, toRevision, counts }),
    ),
  });
  return {
    slug: definition.slug,
    outcome: "upgraded",
    id: roadmapId,
    fromRevision,
    toRevision,
    matchedNodes: matched.size,
    notPresent,
    ...counts,
    unresolved,
    ...nodeValue(definition, linkedAfter, matched.keys()),
  };
}

/** Store reviewed outcome translations on a roadmap created by the editor. */
async function storeLocales(
  tx: DB,
  definition: RoadmapSeedDefinition,
  roadmapId: string,
) {
  const { matched, drift } = matchStoredNodes(
    definition,
    await storedNodes(tx, roadmapId),
  );
  if (drift) throw new Error("roadmap-seed-tree");
  for (const node of definition.nodes) {
    const row = matched.get(node.key);
    if (row && node.learningOutcomeLocales)
      await tx
        .update(schema.roadmapNodes)
        .set({ learningOutcomeLocales: node.learningOutcomeLocales })
        .where(eq(schema.roadmapNodes.id, row.id));
  }
}

export async function applyRoadmapSeed(
  db: DB,
  actorId: string,
  raw: unknown,
  options: {
    dryRun?: boolean;
    now?: Date;
    recordings?: string;
    /** Reviewed earlier file whose roadmaps must be carried forward. */
    previous?: unknown;
  } = {},
) {
  z.string().uuid().parse(actorId);
  const file = validateRoadmapSeed(raw);
  if (options.previous !== undefined) {
    const previous = validateRoadmapSeed(options.previous);
    let issues = carryForwardIssues(previous, file);
    // Only a target change can be explained by a withdrawn listing.
    if (issues.some((issue) => issue.startsWith("changed-targets:"))) {
      // Content-depth 2026-12-10: an old listing target that is not approved
      // in this database (retired, quarantined or absent) may be withdrawn.
      const previousListings = [...listingTargetSlugs(previous)];
      const approvedNow = await approvedIds(
        db,
        schema.listings,
        previousListings,
      );
      issues = carryForwardIssues(
        previous,
        file,
        new Set(previousListings.filter((slug) => !approvedNow.has(slug))),
      );
    }
    if (issues.length)
      throw new Error(`roadmap-seed-carry-forward:${issues.join(",")}`);
  }
  const now = options.now ?? new Date();
  const recordings =
    options.recordings ?? "data/prepkit-seed/repository-recordings";
  const evidence = new Map<string, DerivedEvidence>();
  for (const definition of file.roadmaps)
    if (definition.origin === "derived")
      evidence.set(
        definition.slug,
        await verifyDerivedProvenance(definition, recordings),
      );
  const rollback = new Error("roadmap-seed-dry-run-rollback");
  let report: RoadmapSeedOutcome[] = [];
  try {
    await db.transaction(async (tx) => {
      const scoped = tx as unknown as DB;
      const [actor] = await tx
        .select()
        .from(schema.memberRoles)
        .where(eq(schema.memberRoles.userId, actorId))
        .for("share");
      if (actor?.role !== "admin") throw new Error("seed-admin-required");
      // One seeder at a time; a concurrent run waits and then sees `exists`.
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext('prepkit-roadmap-seed'))`,
      );
      report = [];
      for (const definition of file.roadmaps) {
        const revision = definitionRevision(definition);
        const slugs = (kind: "listing" | "question") => [
          ...new Set(
            definition.nodes.flatMap((node) =>
              node.targets.filter((t) => t.kind === kind).map((t) => t.slug),
            ),
          ),
        ];
        const lookup = {
          listings: await approvedIds(
            scoped,
            schema.listings,
            slugs("listing"),
          ),
          questions: await approvedIds(
            scoped,
            schema.questions,
            slugs("question"),
          ),
        };
        const [existing] = await tx
          .select({ id: schema.roadmaps.id, status: schema.roadmaps.status })
          .from(schema.roadmaps)
          .where(eq(schema.roadmaps.slug, definition.slug))
          .for("update");
        if (existing) {
          const state = await seedState(scoped, existing.id, definition);
          const exists = (
            reason: Extract<
              RoadmapSeedOutcome,
              { outcome: "exists" }
            >["reason"],
          ) =>
            report.push({
              slug: definition.slug,
              outcome: "exists",
              id: existing.id,
              status: existing.status,
              reason,
              revision: state.revision,
            });
          if (state.revision === null) exists("not-seed-owned");
          else if (state.edited) exists("edited-after-seed");
          else if (state.revision >= revision) exists("current");
          else {
            const upgraded = await upgradeSeeded(
              scoped,
              actorId,
              definition,
              existing.id,
              state.revision,
              lookup,
            );
            if (upgraded) report.push(upgraded);
            else exists("drift");
          }
          continue;
        }
        const resolution = resolveRoadmapSeed(definition, lookup);
        const { data: _data, ...summary } = resolution;
        if (!resolution.create) {
          report.push({ outcome: "skipped", revision, ...summary });
          continue;
        }
        const data = resolution.data as NonNullable<typeof resolution.data>;
        const id =
          definition.origin === "derived"
            ? await createDerived(
                scoped,
                actorId,
                definition,
                resolution,
                evidence.get(definition.slug) as DerivedEvidence,
                now,
              )
            : (
                await writeRoadmap(scoped, {
                  action: "create",
                  actorId,
                  idempotencyKey: seedKey(definition.slug, revision),
                  reason: REASON,
                  data,
                })
              ).id;
        if (definition.origin === "original")
          await storeLocales(scoped, definition, id);
        report.push({
          outcome: "created",
          id,
          revision,
          ...summary,
          ...nodeValue(
            definition,
            new Map<string, RoadmapEditorNode["resources"]>(
              data.nodes.map((node) => [node.key, node.resources]),
            ),
            data.nodes.map((node) => node.key),
          ),
        });
      }
      if (options.dryRun) throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
  return { dryRun: Boolean(options.dryRun), roadmaps: report };
}

export const ROADMAP_SEED_FILE = "data/prepkit-seed/roadmap-definitions.json";
/** Prompt 61 reviewed snapshot every later revision must carry forward. */
export const ROADMAP_SEED_PREVIOUS =
  "data/prepkit-seed/roadmap-definitions.prompt61.json";

/**
 * Database-free check of a definitions file (3x prompt 10): schema and
 * value rules, the carry-forward contract, derived provenance, and that
 * every target names a record the reviewed catalog plans to publish.
 * Unknown targets are reported, never dropped from the file.
 */
export async function verifyRoadmapSeedFile(
  raw: unknown,
  previous: unknown,
  catalog: { listings: ReadonlySet<string>; questions: ReadonlySet<string> },
  recordings = "data/prepkit-seed/repository-recordings",
) {
  const file = validateRoadmapSeed(raw);
  const previousFile = validateRoadmapSeed(previous);
  // Content-depth 2026-12-10: only listing targets missing from the reviewed
  // catalog export may leave a carried-forward node.
  const issues = carryForwardIssues(
    previousFile,
    file,
    new Set(
      [...listingTargetSlugs(previousFile)].filter(
        (slug) => !catalog.listings.has(slug),
      ),
    ),
  );
  for (const definition of file.roadmaps)
    if (definition.origin === "derived")
      await verifyDerivedProvenance(definition, recordings);
  const unknownTargets: string[] = [];
  const roadmaps = file.roadmaps.map((definition) => {
    for (const node of definition.nodes)
      for (const target of node.targets)
        if (
          !(
            target.kind === "listing" ? catalog.listings : catalog.questions
          ).has(target.slug)
        )
          unknownTargets.push(`${definition.slug}/${node.key}:${target.slug}`);
    return {
      slug: definition.slug,
      revision: definitionRevision(definition),
      roleId: definition.roleId,
      nodes: definition.nodes.length,
      targets: definition.nodes.reduce((n, node) => n + node.targets.length, 0),
      supportedNodes: definition.nodes.filter(
        (node) => node.targets.length >= 2,
      ).length,
      weakNodes: definition.nodes
        .filter((node) => node.support)
        .map((node) => node.key),
      withOutcome: definition.nodes.filter((node) => node.learningOutcome)
        .length,
      withLocales: definition.nodes.filter(
        (node) => node.learningOutcomeLocales,
      ).length,
      withEffort: definition.nodes.filter((node) => node.effortHours).length,
    };
  });
  return {
    passed: issues.length === 0,
    version: file.version,
    carryForwardIssues: issues,
    unknownTargets,
    roadmaps,
  };
}
