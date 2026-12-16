// @vitest-environment node
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { buildSync } = require(
  require.resolve("esbuild", { paths: [require.resolve("drizzle-kit")] }),
) as { buildSync: (options: Record<string, unknown>) => void };
const root = process.cwd();
const fixture = mkdtempSync(path.join(tmpdir(), "prepkit-p03-coverage-"));
const bundle = path.join(root, "node_modules/.cache/p03-coverage-cli.mjs");
const clock = "2026-10-03T12:00:00.000Z";
let listingCount = 0;

function copy(relative: string) {
  const target = path.join(fixture, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  cpSync(path.join(root, relative), target);
}

function runCoverage() {
  return spawnSync(
    process.execPath,
    [
      bundle,
      "coverage",
      "--file=data/prepkit-seed/approved.json",
      "--roadmaps=data/prepkit-seed/roadmaps.json",
      `--now=${clock}`,
    ],
    {
      cwd: fixture,
      env: { ...process.env, TZ: "UTC" },
      encoding: "utf8",
    },
  );
}

beforeAll(() => {
  for (const file of [
    "data/prepkit-seed/domains.json",
    "data/prepkit-seed/approved.json",
    "data/prepkit-seed/launch-pages.json",
    "data/prepkit-seed/ai-policy-register.json",
  ])
    copy(file);
  // Exercise the fixed-clock CLI without tying fixtures to a live acquisition date.
  const approvedPath = path.join(fixture, "data/prepkit-seed/approved.json");
  const approved = JSON.parse(readFileSync(approvedPath, "utf8")) as Array<{
    kind: string;
    evidence: Record<string, unknown>;
  }>;
  for (const row of approved)
    Object.assign(row.evidence, {
      fetchedAt: clock,
      reviewedAt: clock,
      linkCheckedAt: clock,
    });
  listingCount = approved.filter((row) => row.kind === "listing").length;
  writeFileSync(approvedPath, JSON.stringify(approved));
  writeFileSync(
    path.join(fixture, "data/prepkit-seed/roadmaps.json"),
    `${JSON.stringify([{ roleId: "security-engineer", nodes: 8 }], null, 2)}\n`,
  );
  buildSync({
    entryPoints: [path.join(root, "scripts/prepkit-seed/cli.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    packages: "external",
    outfile: bundle,
    alias: {
      "server-only": path.join(root, "src/test/server-only-shim.ts"),
    },
    banner: {
      js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
    },
  });
});

afterAll(() => {
  rmSync(fixture, { recursive: true, force: true });
  rmSync(bundle, { force: true });
});

describe("prompt 02 coverage command", () => {
  it("runs end to end with fixture inputs, a fixed clock, roadmap evidence, and deterministic replay", () => {
    const first = runCoverage();
    expect(first.status, first.stderr).toBe(0);
    expect(JSON.parse(first.stdout)).toMatchObject({
      counts: { listings: listingCount },
    });
    const firstReport = readFileSync(
      path.join(fixture, "data/prepkit-seed/coverage.json"),
      "utf8",
    );
    const report = JSON.parse(firstReport) as {
      evaluatedAt: string;
      pages: Array<{
        id: string;
        approvedCounts: Record<string, number>;
      }>;
    };
    expect(report.evaluatedAt).toBe(clock);
    expect(
      report.pages.find((page) => page.id === "role-security-engineer"),
    ).toMatchObject({
      approvedCounts: { roadmaps: 1, nodes: 8 },
    });

    const second = runCoverage();
    expect(second.status, second.stderr).toBe(0);
    expect(
      readFileSync(
        path.join(fixture, "data/prepkit-seed/coverage.json"),
        "utf8",
      ),
    ).toBe(firstReport);
  });
});
