// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  PLACEHOLDER_PATTERN,
  findCatalogPlaceholders,
  findSourcePlaceholders,
  isScannedSource,
} from "../../../scripts/guard-placeholder-copy.mjs";

const script = path.resolve("scripts/guard-placeholder-copy.mjs");
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function fixture(files: Record<string, string>) {
  const root = mkdtempSync(path.join(tmpdir(), "prepkit61-placeholder-"));
  roots.push(root);
  for (const [name, body] of Object.entries(files)) {
    const target = path.join(root, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, body);
  }
  return spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
}

describe("placeholder copy guard", () => {
  it("matches every locale's TODO marker but not ordinary words", () => {
    for (const text of ["TODO: name", "TODO : nom", "TODO：名字", "x TODO:y"])
      expect(PLACEHOLDER_PATTERN.test(text), text).toBe(true);
    // Spanish "todo" means "all"; a bare TODO without a colon is not a marker.
    for (const text of ["Borrar todo: filtros", "todos", "TODO list", "TODOS:"])
      expect(PLACEHOLDER_PATTERN.test(text), text).toBe(false);
  });

  it("reports the locale and full key path of every catalog placeholder", () => {
    expect(
      findCatalogPlaceholders(
        {
          prepkit: {
            ok: "Borrar todo",
            landing: { founder: { name: "TODO : votre nom" } },
            list: ["fine", "TODO：故事"],
          },
        },
        "fr",
      ),
    ).toEqual([
      { locale: "fr", key: "prepkit.landing.founder.name" },
      { locale: "fr", key: "prepkit.list.1" },
    ]);
  });

  it("scans rendered string literals and JSX text but not comments", () => {
    const source = [
      "// TODO: a code comment is fine",
      "/* TODO: so is a block comment */",
      'export const a = "TODO: rendered";',
      "export const b = `TODO: template ${1}`;",
      "export const C = () => <p>TODO: visible</p>;",
      'export const D = () => <img alt="TODO: alt" />;',
    ].join("\n");
    expect(
      findSourcePlaceholders("src/fixture.tsx", source).map(
        (item: { line: number }) => item.line,
      ),
    ).toEqual([3, 4, 5, 6]);
  });

  it("skips tests, fixtures and type declarations", () => {
    for (const file of [
      "src/a.test.tsx",
      "src/e2e.spec.ts",
      "src/test/helpers.ts",
      "src/lib/prepkit/fixtures/data.ts",
      "src/types.d.ts",
      "src/script.mjs",
    ])
      expect(isScannedSource(file), file).toBe(false);
    expect(isScannedSource("src/components/prepkit/landing/founder.tsx")).toBe(
      true,
    );
  });

  it("passes the production tree", () => {
    const result = spawnSync(process.execPath, [script], { encoding: "utf8" });
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Placeholder copy guard passed");
  });

  it("fails the build on a catalog placeholder and names the key", () => {
    const result = fixture({
      "messages/en.json": JSON.stringify({ a: { b: "TODO: your name" } }),
      "messages/zh.json": JSON.stringify({ a: { b: "名字" } }),
      "src/ok.tsx": "export const ok = () => <p>Fine</p>;\n",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("messages/en.json: a.b");
    expect(result.stderr).not.toContain("zh.json");
  });

  it("fails the build on rendered source copy and names the file and line", () => {
    const result = fixture({
      "messages/en.json": "{}",
      "src/components/bad.tsx":
        "// TODO: fine\nexport const Bad = () => <h2>TODO: heading</h2>;\n",
      "src/components/bad.test.tsx": 'const fixture = "TODO: in a test";\n',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("src/components/bad.tsx:2");
    expect(result.stderr).not.toContain("bad.test.tsx");
  });

  it("fails closed on an unreadable catalog", () => {
    const result = fixture({ "messages/en.json": "{broken" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("messages/en.json");
  });
});
