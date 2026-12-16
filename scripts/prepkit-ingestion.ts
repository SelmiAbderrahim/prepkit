import { readFile } from "node:fs/promises";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { z } from "zod";

import {
  type AcquisitionSourceDefinition,
  INGESTION_SOURCES,
  INGESTION_SOURCE_IDS,
  type IngestionSourceId,
  isIngestionSourceId,
} from "../src/lib/prepkit/ingestion";
import * as schema from "../src/server/db/schema";
import {
  acquireSource,
  processQueuedRuns,
  recoverAbandonedRuns,
  runIngestionJobs,
} from "../src/server/prepkit/ingestion";
import {
  type SourceFetcher,
  type TreeEntry,
  createGitHubFetcher,
  createRecordedFetcher,
  createRecordingFetcher,
} from "../src/server/prepkit/ingestion-fetch";

import {
  approvedCatalogHashes,
  catalogReview,
  validateCatalogReview,
} from "./prepkit-seed/repository-catalog";

/**
 * PrepKit ingestion job. Run by the operator's scheduler (docs/self-hosting.md)
 * or an operator shell through `pnpm ingest:prepkit`.
 *
 *   --sources=all|<id>[,<id>]  sources to sync (default: all)
 *   --process-queued           only claim admin-requested queued runs
 *   --recorded=<dir>           replay a recording instead of the network
 *   --record=<dir>             fetch live and write a reviewed recording
 *   --record-limit=<n>         pattern-matched files kept per source (default 6)
 *   --trigger=schedule|cli     run trigger label (default: cli)
 *   --reviewed-catalog=<file>  reviewed catalog manifest (default:
 *                              data/prepkit-seed/repository-catalog.json).
 *                              Only approved entries with link evidence from
 *                              the last 30 days may replace existing records;
 *                              a missing file lets a sync stage new rows only.
 *
 * Output is one JSON object per source outcome. It contains counts, codes,
 * and IDs only: no tokens, URLs with credentials, or repository content.
 */

const env = z
  .object({
    DATABASE_URL: z.string().url().optional(),
    PREPKIT_GITHUB_TOKEN: z
      .string()
      .regex(/^(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})$/)
      .optional(),
  })
  .parse({
    DATABASE_URL: process.env.DATABASE_URL || undefined,
    PREPKIT_GITHUB_TOKEN: process.env.PREPKIT_GITHUB_TOKEN || undefined,
  });

function arg(name: string): string | undefined {
  const prefix = `--${name}=`;
  return process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length);
}
const flag = (name: string) => process.argv.includes(`--${name}`);

function selectedSources(): IngestionSourceId[] {
  const raw = arg("sources") ?? "all";
  if (raw === "all") return [...INGESTION_SOURCE_IDS];
  const ids = raw.split(",").map((s) => s.trim());
  for (const id of ids) {
    if (!isIngestionSourceId(id)) {
      throw new Error(`Unknown or non-ingestible source: ${id}`);
    }
  }
  return ids as IngestionSourceId[];
}

function subset(limit: number) {
  return (definition: AcquisitionSourceDefinition, entries: TreeEntry[]) => {
    const keep = new Set<string>([
      definition.licensePath,
      ...definition.fetchPaths,
    ]);
    const matched = entries
      .filter((e) => definition.fetchPattern?.test(e.path))
      .map((e) => e.path)
      .sort()
      .slice(0, limit);
    for (const path of matched) keep.add(path);
    return entries.filter(
      (e) => keep.has(e.path) || definition.metadataPattern?.test(e.path),
    );
  };
}

async function record(dir: string, sources: IngestionSourceId[]) {
  const live = createGitHubFetcher({ token: env.PREPKIT_GITHUB_TOKEN });
  const limit = Number(arg("record-limit") ?? "6");
  const recorder = createRecordingFetcher(live, dir, subset(limit));
  for (const id of sources) {
    const definition = INGESTION_SOURCES[id];
    const acquired = await acquireSource(definition, recorder);
    await recorder.flush(definition);
    console.log(
      JSON.stringify({
        recorded: id,
        commit: acquired.commit,
        headCommit: acquired.headCommit,
        files: acquired.files.size,
        metadata: acquired.metadataPaths.length,
      }),
    );
  }
}

async function main() {
  const sources = selectedSources();
  const recordDir = arg("record");
  if (recordDir) {
    await record(recordDir, sources);
    return 0;
  }
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  const recorded = arg("recorded");
  const fetcher: SourceFetcher = recorded
    ? createRecordedFetcher(recorded)
    : createGitHubFetcher({ token: env.PREPKIT_GITHUB_TOKEN });
  let reviewedHashesBySource: ReadonlyMap<
    IngestionSourceId,
    ReadonlyMap<string, string>
  >;
  try {
    const raw = JSON.parse(
      await readFile(
        arg("reviewed-catalog") ?? "data/prepkit-seed/repository-catalog.json",
        "utf8",
      ),
    );
    const manifest = catalogReview.parse(raw);
    // Stale publication approvals cannot authorize new source changes.
    const current = {
      ...manifest,
      entries: manifest.entries.map((entry) => ({
        ...entry,
        review: {
          ...entry.review,
          status:
            entry.review.status === "approved" &&
            entry.link &&
            Date.now() - Date.parse(entry.link.checkedAt) <= 30 * 86400000
              ? "approved"
              : "pending",
        },
      })),
    };
    reviewedHashesBySource = approvedCatalogHashes(
      validateCatalogReview(current, manifest.entries),
    );
  } catch (error) {
    if (
      !(
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "ENOENT"
      )
    )
      throw new Error("invalid-reviewed-catalog");
    // Without a review manifest, source sync can stage new rows but cannot enrich existing rows.
    reviewedHashesBySource = new Map(
      INGESTION_SOURCE_IDS.map((id) => [id, new Map<string, string>()]),
    );
  }
  const trigger = arg("trigger") === "schedule" ? "schedule" : "cli";
  const client = postgres(env.DATABASE_URL, { prepare: false, max: 2 });
  const db = drizzle(client, { schema });
  try {
    const recovered = await recoverAbandonedRuns(db);
    if (recovered)
      console.log(JSON.stringify({ recoveredAbandonedRuns: recovered }));
    const outcomes = await processQueuedRuns(db, {
      fetcher,
      reviewedHashesBySource,
    });
    if (!flag("process-queued")) {
      const done = new Set(outcomes.map((o) => o.sourceId));
      outcomes.push(
        ...(await runIngestionJobs(
          db,
          sources
            .filter((id) => !done.has(id))
            .map((sourceId) => ({ sourceId, trigger, attempt: 1 })),
          { fetcher, reviewedHashesBySource },
        )),
      );
    }
    for (const outcome of outcomes) console.log(JSON.stringify(outcome));
    return outcomes.some((o) => o.status !== "succeeded") ? 1 : 0;
  } finally {
    await client.end();
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(
      JSON.stringify({
        error: error instanceof Error ? error.message.slice(0, 300) : "failed",
      }),
    );
    process.exit(1);
  },
);
