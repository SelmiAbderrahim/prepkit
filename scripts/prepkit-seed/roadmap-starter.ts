import { createHash } from "node:crypto";
import { and, count, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";

import { validateRoadmapSeed } from "../../src/lib/prepkit/roadmap-seed";
import {
  type RoadmapStarterFile,
  validateRoadmapStarter,
} from "../../src/lib/prepkit/roadmap-starter";
import type { DB } from "../../src/server/db/client";
import * as schema from "../../src/server/db/schema";
import { matchStoredNodes } from "./roadmaps";

/**
 * Prompt 68: apply the reviewed starter tracks. The file is checked against
 * the reviewed definitions first (PrepKit-written roadmaps only, 3 to 8 real
 * steps in path order, no weak step, at most half the hours), then, for each
 * listed roadmap, the `starter` flag is set on exactly the listed steps and
 * cleared on every other node of that roadmap. Roadmaps the file does not
 * list are never read or written. A roadmap that is missing, or whose stored
 * tree no longer matches its definition, is skipped and reported.
 *
 * Admin actor only, one run at a time (advisory lock), one transaction, and
 * idempotent: a second run reports `unchanged` and writes no audit row.
 * `dryRun` rolls back after the report.
 */
export const ROADMAP_STARTER_FILE = "data/prepkit-seed/roadmap-starter.json";
const REASON = "Prompt 68 reviewed roadmap starter track.";
const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

export type RoadmapStarterOutcome = {
  slug: string;
  outcome: "applied" | "unchanged" | "skipped-missing" | "skipped-drift";
  steps: number;
};

/** Reviewed role directory page slugs (they share `/roadmaps/`). */
export function rolePageSlugs(raw: unknown): string[] {
  const parsed = z
    .object({
      pages: z.array(
        z.object({ family: z.string(), slug: z.string() }).passthrough(),
      ),
    })
    .passthrough()
    .parse(raw);
  return parsed.pages
    .filter((page) => page.family === "role")
    .map((page) => page.slug);
}

/** Database-free check, for `roadmap-starter-verify`. */
export function verifyRoadmapStarterFile(
  raw: unknown,
  definitionsRaw: unknown,
  rolePages: Iterable<string> = [],
) {
  const file = validateRoadmapStarter(
    raw,
    validateRoadmapSeed(definitionsRaw),
    rolePages,
  );
  return {
    roadmaps: file.roadmaps.length,
    steps: file.roadmaps.reduce((sum, entry) => sum + entry.steps.length, 0),
  };
}

export async function applyRoadmapStarter(
  db: DB,
  actorId: string,
  raw: unknown,
  definitionsRaw: unknown,
  options: { dryRun?: boolean; rolePages?: Iterable<string> } = {},
) {
  z.string().uuid().parse(actorId);
  const definitions = validateRoadmapSeed(definitionsRaw);
  const file: RoadmapStarterFile = validateRoadmapStarter(
    raw,
    definitions,
    options.rolePages ?? [],
  );
  const report: RoadmapStarterOutcome[] = [];
  const rollback = new Error("roadmap-starter-dry-run");
  try {
    await db.transaction(async (tx) => {
      const [actor] = await tx
        .select()
        .from(schema.memberRoles)
        .where(eq(schema.memberRoles.userId, actorId))
        .for("share");
      if (actor?.role !== "admin")
        throw new Error("roadmap-starter-admin-required");
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext('prepkit-roadmap-starter'))`,
      );
      report.length = 0;
      for (const entry of file.roadmaps) {
        const definition = definitions.roadmaps.find(
          (item) => item.slug === entry.slug,
        );
        const steps = entry.steps.length;
        const [roadmap] = await tx
          .select({ id: schema.roadmaps.id, origin: schema.roadmaps.origin })
          .from(schema.roadmaps)
          .where(eq(schema.roadmaps.slug, entry.slug))
          .for("update");
        if (!roadmap || !definition) {
          report.push({ slug: entry.slug, outcome: "skipped-missing", steps });
          continue;
        }
        // The definition said original; the stored row must agree.
        if (roadmap.origin !== "original")
          throw new Error(`roadmap-starter-not-original\n${entry.slug}`);
        const stored = await tx
          .select({
            id: schema.roadmapNodes.id,
            parentId: schema.roadmapNodes.parentId,
            title: schema.roadmapNodes.title,
            position: schema.roadmapNodes.position,
            learningOutcome: schema.roadmapNodes.learningOutcome,
            learningOutcomeLocales: schema.roadmapNodes.learningOutcomeLocales,
            effortHours: schema.roadmapNodes.effortHours,
            starter: schema.roadmapNodes.starter,
          })
          .from(schema.roadmapNodes)
          .where(eq(schema.roadmapNodes.roadmapId, roadmap.id));
        const { matched, notPresent, drift } = matchStoredNodes(
          definition,
          stored,
        );
        if (
          drift ||
          entry.steps.some(
            (key) => notPresent.includes(key) || !matched.has(key),
          )
        ) {
          report.push({ slug: entry.slug, outcome: "skipped-drift", steps });
          continue;
        }
        const parents = new Set(stored.map((node) => node.parentId));
        const desired = new Set<string>();
        for (const key of entry.steps) {
          const node = matched.get(key) as (typeof stored)[number];
          if (node.parentId === null || parents.has(node.id))
            throw new Error(`roadmap-starter-not-a-step\n${entry.slug}:${key}`);
          desired.add(node.id);
        }
        const current = new Set(
          stored.filter((node) => node.starter).map((node) => node.id),
        );
        const key = (ids: Set<string>) => [...ids].sort().join(",");
        if (key(current) === key(desired)) {
          report.push({ slug: entry.slug, outcome: "unchanged", steps });
          continue;
        }
        const clear = [...current].filter((id) => !desired.has(id));
        const set = [...desired].filter((id) => !current.has(id));
        if (clear.length)
          await tx
            .update(schema.roadmapNodes)
            .set({ starter: false })
            .where(
              and(
                eq(schema.roadmapNodes.roadmapId, roadmap.id),
                inArray(schema.roadmapNodes.id, clear),
              ),
            );
        if (set.length)
          await tx
            .update(schema.roadmapNodes)
            .set({ starter: true })
            .where(
              and(
                eq(schema.roadmapNodes.roadmapId, roadmap.id),
                inArray(schema.roadmapNodes.id, set),
              ),
            );
        // New public directory revision (every cache key built from it).
        // `version` stays: it belongs to the definition seed and editor.
        await tx
          .update(schema.roadmaps)
          .set({ updatedAt: new Date() })
          .where(eq(schema.roadmaps.id, roadmap.id));
        // Its own aggregate, so the definition seed never reads this write
        // as an editor edit. A later identical transition is a new write:
        // its key carries the earlier write count.
        const [{ value: earlier } = { value: 0 }] = await tx
          .select({ value: count() })
          .from(schema.editorialAuditEvents)
          .where(
            and(
              eq(schema.editorialAuditEvents.aggregate, "roadmap_starter"),
              eq(schema.editorialAuditEvents.entityId, roadmap.id),
            ),
          );
        await tx.insert(schema.editorialAuditEvents).values({
          actorUserId: actorId,
          aggregate: "roadmap_starter",
          entityId: roadmap.id,
          action: "update",
          reason: REASON,
          idempotencyKey: sha256(
            `roadmap-starter:${entry.slug}:${earlier}:${key(current)}->${key(desired)}`,
          ),
          requestHash: sha256(JSON.stringify(entry)),
        });
        report.push({ slug: entry.slug, outcome: "applied", steps });
      }
      if (options.dryRun) throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
  return { dryRun: Boolean(options.dryRun), roadmaps: report };
}
