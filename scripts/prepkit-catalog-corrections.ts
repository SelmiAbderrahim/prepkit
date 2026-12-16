import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { z } from "zod";

import type { DB } from "../src/server/db/client";
import * as schema from "../src/server/db/schema";
import { applyCatalogCorrections } from "../src/server/prepkit/catalog-corrections";

/**
 * Prompt 62 catalog corrections (P1-23 unknown levels, P1-30 roadmap roles).
 *
 *   pnpm catalog:corrections            # dry run (default): plan only
 *   pnpm catalog:corrections --apply    # write through the audited services
 *
 * Needs DATABASE_URL; --apply also needs PREPKIT_SEED_ACTOR_ID (an admin).
 * Prints counts and public slugs only. Safe to re-run: a second --apply
 * finds nothing to change.
 */
const apply = process.argv.includes("--apply");
const environment = z
  .object({
    DATABASE_URL: z.string().url(),
    PREPKIT_SEED_ACTOR_ID: apply ? z.string().uuid() : z.string().optional(),
  })
  .safeParse(process.env);
if (!environment.success) {
  console.error(
    apply
      ? "DATABASE_URL and PREPKIT_SEED_ACTOR_ID (admin) are required for --apply"
      : "DATABASE_URL is required",
  );
  process.exit(2);
}
// One-shot process: no Redis client may keep it alive.
// biome-ignore lint/performance/noDelete: an empty string is still "set".
delete process.env.REDIS_URL;
const connection = postgres(environment.data.DATABASE_URL, {
  max: 1,
  prepare: false,
  onnotice: () => {},
});
const db = drizzle(connection, { schema }) as unknown as DB;
const count = (rows: Array<{ sourceRepo: string }>) =>
  rows.reduce<Record<string, number>>((acc, row) => {
    acc[row.sourceRepo] = (acc[row.sourceRepo] ?? 0) + 1;
    return acc;
  }, {});
try {
  const result = await applyCatalogCorrections(db, {
    actorId: environment.data.PREPKIT_SEED_ACTOR_ID ?? "",
    dryRun: !apply,
  });
  const { plan } = result;
  console.log(
    JSON.stringify(
      {
        mode: apply ? "apply" : "dry-run",
        difficulty: {
          planned: plan.difficulty.length,
          bySource: count(plan.difficulty),
          applied: result.applied.difficulty,
          skippedForReview: plan.difficultySkipped.map((r) => r.slug),
        },
        roadmaps: {
          planned: plan.roadmaps.map((r) => `${r.slug}: ${r.from} -> ${r.to}`),
          applied: result.applied.roadmaps,
          skippedRetired: plan.roadmapsSkipped.map((r) => r.slug),
        },
        conflicts: result.conflicts,
      },
      null,
      2,
    ),
  );
  process.exitCode = result.conflicts.length ? 1 : 0;
} finally {
  await connection.end();
}
