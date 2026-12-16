#!/usr/bin/env node
/**
 * Diff-coverage gate.
 *
 * Fails unless at least `DIFF_COVERAGE_MIN` percent (default 80) of the
 * executable `src/**\/*.{ts,tsx}` lines introduced or modified by this
 * branch are covered by the unit suite. Files with no coverage entry count
 * all of their touched lines as uncovered. Global coverage is NOT
 * checked — an untested legacy file can only break a PR that touched it.
 *
 * Inputs:
 *   - `coverage/coverage-final.json` — istanbul-shaped report emitted by
 *     the `json` reporter in `vitest.config.ts` (`pnpm test:coverage`).
 *   - `git diff --unified=0 <base>...HEAD` — the changed line numbers.
 *
 * Usage:
 *   pnpm test:coverage && node scripts/diff-coverage.mjs
 *   DIFF_COVERAGE_BASE=origin/develop node scripts/diff-coverage.mjs
 *
 * Exit codes: 0 = every touched line covered, 1 = uncovered lines (or a
 * missing/unreadable coverage report).
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const REPO = process.cwd();
const REPORT = path.join(REPO, "coverage", "coverage-final.json");
const BASE = process.env.DIFF_COVERAGE_BASE ?? "origin/main";
const MIN_PERCENT = Number(process.env.DIFF_COVERAGE_MIN ?? "80");

/**
 * Paths excluded from the gate: the test files themselves (an unreached
 * assertion inside a spec is not a product regression) and the shared
 * harness, which mirrors `coverage.exclude` in `vitest.config.ts`.
 *
 * Everything else under `src/` is in scope. Vitest's v8 provider reports
 * *every* file matched by `coverage.include`, not just the ones a test
 * imported, so a file with genuinely no executable statements (a
 * type-only module) arrives with an empty statement map and passes,
 * while a real module no test ever touched arrives at 0% and fails.
 */
const SKIP = [/\.d\.ts$/, /\.(test|spec)\.(ts|tsx)$/, /^src\/test\//];

function git(...args) {
  return execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** Files added/copied/modified/renamed on this branch, relative to REPO. */
function changedFiles() {
  const out = git(
    "diff",
    "--name-only",
    "--diff-filter=ACMR",
    `${BASE}...HEAD`,
  );
  return out
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .filter((f) => /^src\/.*\.(ts|tsx)$/.test(f))
    .filter((f) => !SKIP.some((re) => re.test(f)))
    .filter((f) => existsSync(path.join(REPO, f)));
}

/** Line numbers present on the HEAD side of the diff for one file. */
function changedLines(file) {
  const out = git("diff", "--unified=0", `${BASE}...HEAD`, "--", file);
  const lines = new Set();
  for (const hunk of out.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)) {
    const start = Number(hunk[1]);
    const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
    for (let i = 0; i < count; i++) lines.add(start + i);
  }
  return lines;
}

/**
 * Istanbul line coverage for one report entry: a line is executable when a
 * statement *starts* on it, and its hit count is the max across those
 * statements. Multi-line statements therefore only mark their first line,
 * which is what `istanbul`'s own line summary does.
 */
function lineHits(entry) {
  const hits = new Map();
  for (const [id, stmt] of Object.entries(entry.statementMap ?? {})) {
    const line = stmt?.start?.line;
    if (!line) continue;
    const count = entry.s?.[id] ?? 0;
    hits.set(line, Math.max(hits.get(line) ?? 0, count));
  }
  return hits;
}

function main() {
  if (!existsSync(REPORT)) {
    console.error(
      `diff-coverage: ${path.relative(REPO, REPORT)} not found — run \`pnpm test:coverage\` first.`,
    );
    process.exit(1);
  }

  const files = changedFiles();
  if (files.length === 0) {
    console.log(`diff-coverage: no src/ TypeScript changed vs ${BASE} — pass.`);
    return;
  }

  const report = JSON.parse(readFileSync(REPORT, "utf8"));
  // Report keys are absolute paths; index them by repo-relative path.
  const byRelPath = new Map();
  for (const [key, entry] of Object.entries(report)) {
    byRelPath.set(path.relative(REPO, entry.path ?? key), entry);
  }

  const failures = [];
  let executable = 0;
  let uncoveredTotal = 0;
  for (const file of files) {
    const entry = byRelPath.get(file);
    const touched = [...changedLines(file)].sort((a, b) => a - b);
    if (!entry) {
      failures.push({ file, lines: touched, reason: "no coverage entry" });
      executable += touched.length;
      uncoveredTotal += touched.length;
      continue;
    }
    const hits = lineHits(entry);
    executable += touched.filter((l) => hits.has(l)).length;
    const uncovered = touched.filter((l) => hits.get(l) === 0);
    uncoveredTotal += uncovered.length;
    if (uncovered.length > 0) {
      failures.push({ file, lines: uncovered, reason: "uncovered lines" });
    }
  }

  const checked = files.length;
  const percent =
    executable === 0 ? 100 : ((executable - uncoveredTotal) / executable) * 100;
  if (percent >= MIN_PERCENT) {
    console.log(
      `diff-coverage: ${checked} changed file(s) vs ${BASE} — ${percent.toFixed(1)}% of touched executable lines covered (min ${MIN_PERCENT}%).`,
    );
    return;
  }

  console.error(
    `diff-coverage: ${percent.toFixed(1)}% of touched executable lines covered, below the ${MIN_PERCENT}% minimum (${failures.length}/${checked} changed file(s) have uncovered lines, base ${BASE}).\n`,
  );
  for (const f of failures) {
    console.error(`  ${f.file} — ${f.reason}`);
    for (const line of f.lines) console.error(`    ${f.file}:${line}`);
  }
  console.error(
    `\nCover enough touched lines under src/ to reach ${MIN_PERCENT}% (set DIFF_COVERAGE_MIN to change the gate).`,
  );
  process.exit(1);
}

main();
