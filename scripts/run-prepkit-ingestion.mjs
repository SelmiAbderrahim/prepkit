import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

// Bundles a PrepKit ingestion TypeScript entry point with the same esbuild
// that drizzle-kit ships, then runs it with the caller's arguments.
const require = createRequire(import.meta.url);
const { build } = require(
  require.resolve("esbuild", { paths: [require.resolve("drizzle-kit")] }),
);
const entry = process.argv[2];
const allowed = new Set([
  "scripts/prepkit-support-maintenance.ts",
  "scripts/prepkit-indexnow.ts",
  "scripts/prepkit-ingestion.ts",
  "scripts/prepkit-seed/cli.ts",
  "scripts/prepkit-ingestion-dry-run.ts",
  "scripts/prepkit-submission-badges.ts",
  "scripts/prepkit-newsletter-retention.ts",
  "scripts/prepkit-catalog-corrections.ts",
  "scripts/prepkit-rubric-backfill.ts",
  "scripts/prepkit-notifications.ts",
  "scripts/replay-prepkit-prompts.ts",
]);
if (!allowed.has(entry)) {
  console.error("Usage: run-prepkit-ingestion.mjs <allowed entry> [args]");
  process.exit(2);
}
const outfile = path.resolve(
  `node_modules/.cache/${path.basename(entry, ".ts")}.mjs`,
);
await build({
  entryPoints: [entry],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  outfile,
  alias: {
    "server-only": "./src/test/server-only-shim.ts",
  },
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
  },
});
const result = spawnSync(
  process.execPath,
  [outfile, ...process.argv.slice(3)],
  {
    stdio: "inherit",
    env: process.env,
  },
);
process.exit(result.status ?? 1);
