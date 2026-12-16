// @vitest-environment node
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import boilerplate from "../../../quality/summary-boilerplate.json";
import { summaryBoilerplateProblems } from "../../../scripts/guard-summary-boilerplate.mjs";
import { isBoilerplateSummary, shownSummary } from "./summary-boilerplate";

const script = path.resolve("scripts/guard-summary-boilerplate.mjs");
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

const sentences = boilerplate.sentences;
const record = (sourceKey: string, summary: (locale: string) => string) => ({
  sourceId: "fixture",
  sourceKey,
  contentHash: "a".repeat(64),
  editorial: {
    locales: Object.fromEntries(
      Object.keys(sentences).map((locale) => [
        locale,
        { summary: summary(locale) },
      ]),
    ),
  },
});
const generic = (locale: string) =>
  `${sentences[locale as keyof typeof sentences][0]} Topics: One; Two.`;
const specific = () => "Walks through consistent hashing with a worked ring.";

describe("summary boilerplate (prompt 64 P1-4)", () => {
  it("hides every listed sentence in every locale, and nothing else", () => {
    for (const list of Object.values(sentences))
      for (const sentence of list) {
        expect(isBoilerplateSummary(`${sentence} Topics: Arrays.`)).toBe(true);
        expect(shownSummary(`  ${sentence}`)).toBeNull();
      }
    expect(shownSummary(specific())).toBe(specific());
    expect(shownSummary("")).toBeNull();
    expect(shownSummary(null)).toBeNull();
  });

  it("fails on an unqueued generic summary, a stale queue entry and a missing record", () => {
    const problems = summaryBoilerplateProblems({
      sentences,
      editorial: {
        entries: [
          record("generic-unqueued", generic),
          record("rewritten", specific),
          record("generic-queued", generic),
        ],
      },
      queue: {
        entries: [
          { sourceId: "fixture", sourceKey: "rewritten" },
          { sourceId: "fixture", sourceKey: "generic-queued" },
          { sourceId: "fixture", sourceKey: "gone" },
        ],
      },
    });
    expect(problems).toEqual([
      "generic summary not queued: fixture generic-unqueued (ar, de, en, es, fr, ja, ru, zh)",
      "queued summary is no longer generic, remove it from the queue: fixture rewritten",
      "queued record has no reviewed editorial: fixture gone",
    ]);
  });

  it("exits 1 on a negative fixture and 0 on the repository data", () => {
    const root = mkdtempSync(path.join(tmpdir(), "prepkit64-boilerplate-"));
    roots.push(root);
    for (const dir of ["quality", "data/prepkit-seed"])
      mkdirSync(path.join(root, dir), { recursive: true });
    copyFileSync(
      "quality/summary-boilerplate.json",
      path.join(root, "quality/summary-boilerplate.json"),
    );
    writeFileSync(
      path.join(root, "data/prepkit-seed/listing-editorial.json"),
      JSON.stringify({ entries: [record("generic-unqueued", generic)] }),
    );
    writeFileSync(
      path.join(root, "data/prepkit-seed/listing-summary-rewrite-queue.json"),
      JSON.stringify({ entries: [] }),
    );
    const failing = spawnSync(process.execPath, [script], {
      env: { ...process.env, PREPKIT_GUARD_ROOT: root },
      encoding: "utf8",
    });
    expect(failing.status).toBe(1);
    expect(failing.stderr).toContain("generic summary not queued");

    const passing = spawnSync(process.execPath, [script], {
      env: { ...process.env, PREPKIT_GUARD_ROOT: process.cwd() },
      encoding: "utf8",
    });
    expect(passing.stderr).toBe("");
    expect(passing.status).toBe(0);
    const queue = JSON.parse(
      readFileSync(
        "data/prepkit-seed/listing-summary-rewrite-queue.json",
        "utf8",
      ),
    ) as { entries: unknown[] };
    expect(passing.stdout).toContain(`${queue.entries.length} record(s)`);
  });
});
