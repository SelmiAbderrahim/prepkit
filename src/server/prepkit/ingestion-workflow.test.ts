/** @vitest-environment node */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

describe("PrepKit ingestion workflow supply-chain contract", () => {
  const workflow = readFileSync(
    ".github/workflows/prepkit-ingestion.yml",
    "utf8",
  );
  const cli = readFileSync("scripts/prepkit-ingestion.ts", "utf8");

  it("only runs the offline proof, without a schedule or a secret", () => {
    expect(workflow).toContain("pnpm ingest:prepkit:dry-run");
    expect(workflow).not.toMatch(/schedule:|workflow_dispatch:|secrets\./);
    expect(workflow).not.toContain("pull_request_target");
  });

  it("pins every action to a full commit and grants read-only contents", () => {
    const actions = [...workflow.matchAll(/uses:\s*(\S+)/g)].map(
      (match) => match[1],
    );
    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) expect(action).toMatch(/@[a-f0-9]{40}$/);
    expect(workflow).toMatch(/permissions:\s*\n\s*contents: read/);
  });

  it("never executes scripts, installers, or package managers from acquired source repositories", () => {
    expect(workflow).not.toMatch(
      /working-directory:\s*(?:\/tmp|quality\/ingestion-recordings)/,
    );
    expect(workflow).not.toMatch(
      /\b(?:bash|sh|node|npm|pnpm|yarn)\s+[^\n]*(?:clone|checkout-source|source-repo)/i,
    );
    expect(workflow).not.toContain("git clone");
  });

  it("keeps CLI arguments fail-closed and exit codes tied to source outcomes", () => {
    for (const argument of [
      "sources",
      "process-queued",
      "recorded",
      "record",
      "record-limit",
      "trigger",
    ]) {
      expect(cli).toContain(`\"${argument}\"`);
    }
    expect(cli).toContain("Unknown or non-ingestible source");
    expect(cli).toContain(
      'outcomes.some((o) => o.status !== "succeeded") ? 1 : 0',
    );
    expect(cli).toContain(
      'error instanceof Error ? error.message.slice(0, 300) : "failed"',
    );
    expect(cli).not.toMatch(
      /console\.log\([^\n]*(?:token|licenseText|content)/i,
    );
  });

  it("gives the dry run the database name that its guard accepts", () => {
    const name = /pathname === "\/([a-z_]+)"/.exec(
      readFileSync("scripts/prepkit-ingestion-dry-run.ts", "utf8"),
    )?.[1];
    const workflow = readFileSync(
      ".github/workflows/prepkit-ingestion.yml",
      "utf8",
    );
    expect(name).toBeTruthy();
    expect(workflow).toContain(`POSTGRES_DB: ${name}\n`);
    expect(workflow).toContain(`localhost:5432/${name}\n`);
  });
});
