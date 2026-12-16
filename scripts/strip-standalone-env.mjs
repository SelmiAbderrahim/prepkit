#!/usr/bin/env node
// Next's standalone output copies every root `.env*` file next to
// `server.js`. Runtime configuration is injected by the container or the
// test harness, and the root `.env` may hold operator-only CLI credentials
// (for example the Firecrawl acquisition key), so the copies are removed
// from the bundle after each build.
import { existsSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The standalone directory of this build: Next's `distDir` follows
 * `NEXT_DIST_DIR` (see `next.config.ts`), so a build into another dist dir
 * strips the copies there, not in `.next`.
 */
export function standaloneDirectory(env = process.env) {
  return path.join(env.NEXT_DIST_DIR || ".next", "standalone");
}

export function stripStandaloneEnv(directory) {
  if (!existsSync(directory)) return [];
  const removed = readdirSync(directory).filter(
    (name) => name === ".env" || name.startsWith(".env."),
  );
  for (const name of removed)
    rmSync(path.join(directory, name), { force: true });
  return removed.sort();
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const removed = stripStandaloneEnv(standaloneDirectory());
  console.log(
    `Standalone bundle: removed ${removed.length} copied environment file(s).`,
  );
}
