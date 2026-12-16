import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

const validator = path.resolve(
  process.cwd(),
  "scripts/validate-prepkit-manifest.mjs",
);
const temporaryRepos: string[] = [];

function validate(entries: unknown[], source = "export const value = 1;\n") {
  const repo = mkdtempSync(path.join(tmpdir(), "prepkit-manifest-"));
  temporaryRepos.push(repo);
  mkdirSync(path.join(repo, "quality"), { recursive: true });
  mkdirSync(path.join(repo, "src/lib/prepkit"), { recursive: true });
  writeFileSync(
    path.join(repo, "quality/prepkit-source-manifest.json"),
    `${JSON.stringify(entries)}\n`,
  );
  writeFileSync(path.join(repo, "src/lib/prepkit/example.ts"), source);
  writeFileSync(
    path.join(repo, "src/lib/prepkit/alternate.ts"),
    "export const alternate = 2;\n",
  );
  return spawnSync(process.execPath, [validator], {
    cwd: repo,
    encoding: "utf8",
  });
}

afterEach(() => {
  for (const repo of temporaryRepos.splice(0)) {
    rmSync(repo, { recursive: true, force: true });
  }
});

describe("PrepKit manifest validator", () => {
  it("accepts a sorted production-source manifest", () => {
    const result = validate(["src/lib/prepkit/example.ts"]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("1 production source(s) valid");
  });

  it.each([
    ["test", "src/lib/prepkit/example.test.ts"],
    ["e2e test support", "src/lib/prepkit/example.e2e.ts"],
    ["fixture", "src/lib/prepkit/example.fixture.ts"],
    ["declaration", "src/lib/prepkit/example.d.ts"],
    ["generated", "src/lib/prepkit/example.generated.ts"],
    ["outside src", "quality/example.ts"],
  ])("rejects a %s path", (_label, entry) => {
    const result = validate([entry]);
    expect(result.status).toBe(1);
  });

  it("rejects duplicate entries", () => {
    const result = validate([
      "src/lib/prepkit/example.ts",
      "src/lib/prepkit/example.ts",
    ]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("duplicate entry");
  });

  it("rejects unsorted entries", () => {
    const result = validate([
      "src/lib/prepkit/example.ts",
      "src/lib/prepkit/alternate.ts",
    ]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("entries must be sorted");
  });

  it("rejects coverage-ignore directives in production sources", () => {
    const result = validate(
      ["src/lib/prepkit/example.ts"],
      "/* c8 ignore next */\nexport const value = 1;\n",
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("coverage-ignore directives");
  });
});
