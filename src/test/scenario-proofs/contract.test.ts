// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { readScenarios } from "../../../scripts/prepkit-seed/scenarios";

/**
 * Prompt 67 R.3/R.4: every machine-verified scenario ships a defect proof
 * whose `buggy.ts` is the scenario's code byte for byte, and only TypeScript
 * scenarios claim machine verification.
 */
const PROOFS = path.join(process.cwd(), "src/test/scenario-proofs");
const { scenarios, problems } = await readScenarios();

describe("scenario defect proofs", () => {
  it("reads every scenario file without problems", () => {
    expect(problems).toEqual([]);
    expect(scenarios.length).toBeGreaterThanOrEqual(12);
  });

  it("has exactly one starter per mode", () => {
    const starters = scenarios.filter((item) => item.starter);
    expect(starters.map((item) => item.mode).sort()).toEqual([
      "direct_verify",
      "review",
    ]);
  });

  for (const item of scenarios) {
    it(`${item.slug}: verification claim matches its proof`, () => {
      const dir = path.join(PROOFS, item.slug);
      if (item.verification !== "machine-verified") {
        expect(item.language).not.toBe("typescript");
        return;
      }
      expect(item.language).toBe("typescript");
      for (const file of ["buggy.ts", "fixed.ts", "proof.test.ts"])
        expect(existsSync(path.join(dir, file))).toBe(true);
      expect(readFileSync(path.join(dir, "buggy.ts"), "utf8")).toBe(item.code);
      const proof = readFileSync(path.join(dir, "proof.test.ts"), "utf8");
      for (const defect of item.defects) expect(proof).toContain(defect.id);
    });
  }
});
