// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = process.cwd();
const databaseUrl = process.env.TEST_DATABASE_URL;
const redisUrl = process.env.TEST_REDIS_URL ?? process.env.REDIS_URL;
const fixture = mkdtempSync(path.join(tmpdir(), "prepkit-p11-roadmap-cli-"));
const changedPrevious = path.join(fixture, "changed-previous.json");
const emptyApproved = path.join(fixture, "empty-approved.json");

function runCommand(command: string, ...args: string[]) {
  return spawnSync("pnpm", ["seed:prepkit", command, ...args], {
    cwd: root,
    env: {
      ...process.env,
      TZ: "UTC",
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
      PREPKIT_SEED_ACTOR_ID: "61150000-0000-4000-8000-000000000001",
    },
    encoding: "utf8",
  });
}

function run(...args: string[]) {
  return runCommand("roadmap-seed-verify", ...args);
}

function output(result: ReturnType<typeof run>) {
  const line = result.stdout
    .trim()
    .split("\n")
    .reverse()
    .find((candidate) => candidate.startsWith("{"));
  if (!line) throw new Error("roadmap verifier produced no JSON output");
  return JSON.parse(line);
}

beforeAll(() => {
  if (!databaseUrl || !redisUrl)
    throw new Error(
      "TEST_DATABASE_URL and TEST_REDIS_URL or REDIS_URL are required for the mutating roadmap CLI test",
    );
  const previous = JSON.parse(
    readFileSync("data/prepkit-seed/roadmap-definitions.prompt61.json", "utf8"),
  );
  previous.roadmaps[0].title = "Changed historical title";
  writeFileSync(changedPrevious, JSON.stringify(previous));
  writeFileSync(emptyApproved, "[]");
});

afterAll(() => {
  rmSync(fixture, { recursive: true, force: true });
});

describe("roadmap-seed-verify CLI", () => {
  it("returns zero with the deterministic checked-in definitions", () => {
    const result = run();
    expect(result.status, result.stderr).toBe(0);
    expect(output(result)).toMatchObject({
      passed: true,
      // Prompt 65 adds the 39-node Forward Deployed Engineer roadmap.
      // Prompt 67 adds the 41-node AI engineer roadmap (four weak steps).
      roadmaps: 16,
      nodes: 236,
      weakNodes: [
        "behavioral-star-interviews/introduction",
        "ml-engineer-interview-prep/experiments",
        "security-engineer-interview-prep/fundamentals",
        "engineering-manager-interview-prep/growth",
        "ai-engineer-interview-prep/prompting-structured",
        "ai-engineer-interview-prep/retrieval-debugging",
        "ai-engineer-interview-prep/evaluation-judges",
        "ai-engineer-interview-prep/agents-multi",
      ],
      carryForwardIssues: [],
      unknownTargets: [],
    });
  });

  it("returns nonzero when reviewed content was rewritten", () => {
    const result = run(`--previous=${changedPrevious}`);
    expect(result.status).toBe(1);
    expect(output(result)).toMatchObject({
      passed: false,
      carryForwardIssues: expect.arrayContaining([
        "changed-title:grind-75-by-topic",
      ]),
    });
  });

  it("returns nonzero and reports unknown public targets", () => {
    const result = run(`--approved=${emptyApproved}`);
    expect(result.status).toBe(1);
    const report = output(result) as { unknownTargets: string[] };
    expect(report.unknownTargets.length).toBeGreaterThan(0);
    expect(report.unknownTargets[0]).toMatch(/^[^/]+\/[^:]+:/);
  });

  it("refuses the mutating roadmap seed when --previous was rewritten", () => {
    const result = runCommand("roadmap-seed", `--previous=${changedPrevious}`);
    expect(result.status).toBe(1);
    expect(`${result.stdout}\n${result.stderr}`).toContain(
      "roadmap-seed-carry-forward:changed-title:grind-75-by-topic",
    );
  });
});
