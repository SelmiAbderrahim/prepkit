// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  LOCALES,
  catalogIndex,
  findMissingMessages,
  isScannedSource,
} from "../../../scripts/guard-missing-messages.mjs";

const script = path.resolve("scripts/guard-missing-messages.mjs");
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

const catalog = {
  prepkit: {
    console: { work: { fields: { title: "Title" } } },
    legal: { sections: [{ body: "First" }, { body: "Second" }] },
    registries: { topics: { arrays: "Arrays" } },
  },
};

function fixture(
  files: Record<string, string>,
  messages: Record<string, unknown> = {},
) {
  const root = mkdtempSync(path.join(tmpdir(), "prepkit62-messages-"));
  roots.push(root);
  for (const locale of LOCALES)
    files[`messages/${locale}.json`] ??= JSON.stringify(
      messages[locale] ?? catalog,
    );
  for (const [name, body] of Object.entries(files)) {
    const target = path.join(root, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, body);
  }
  return spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
}

describe("missing translation guard", () => {
  const index = catalogIndex(catalog);

  it("indexes leaves, namespaces and array items", () => {
    expect(index.leaves.has("prepkit.console.work.fields.title")).toBe(true);
    expect(index.leaves.has("prepkit.legal.sections.1.body")).toBe(true);
    expect(index.nodes.has("prepkit.console.work")).toBe(true);
  });

  it("reports a translator call whose key is missing", () => {
    const source = [
      'const t = useTranslations("prepkit.console.work");',
      't("fields.title");',
      't("fields.publisher");',
      't.has("fields.optional");',
    ].join("\n");
    expect(findMissingMessages("src/a.tsx", source, index)).toEqual([
      {
        file: "src/a.tsx",
        line: 3,
        key: "prepkit.console.work.fields.publisher",
        kind: "translator call",
      },
    ]);
  });

  it("resolves server translators, rich calls and array paths", () => {
    const source = [
      'const t = await getTranslations({ locale, namespace: "prepkit" });',
      't.rich("legal.sections.1.body", {});',
      't.raw("legal.sections");',
      't("legal.sections.2.body");',
    ].join("\n");
    expect(
      findMissingMessages("src/b.tsx", source, index).map((item) => item.key),
    ).toEqual(["prepkit.legal.sections.2.body"]);
  });

  it("accepts a key that any same-named translator in the file owns", () => {
    const source = [
      'const t = useTranslations("prepkit.console.work");',
      'const t = useTranslations("prepkit.registries");',
      't("topics.arrays");',
      't("fields.title");',
    ].join("\n");
    expect(findMissingMessages("src/c.tsx", source, index)).toEqual([]);
  });

  it("reports an empty dynamic prefix and a dangling message-key field", () => {
    const source = [
      'const t = useTranslations("prepkit.console.work");',
      "t(`fields.${name}`);",
      "t(`labels.${name}`);",
      'const entry = { nameKey: "prepkit.registries.topics.graphs" };',
      'const ok = { nameKey: "prepkit.registries.topics.arrays" };',
      'const bucket = "prepkit.account.read";',
    ].join("\n");
    expect(
      findMissingMessages("src/d.tsx", source, index).map((item) => item.key),
    ).toEqual([
      "prepkit.console.work.labels.",
      "prepkit.registries.topics.graphs",
    ]);
  });

  it("scans production TypeScript only", () => {
    expect(isScannedSource("src/components/a.tsx")).toBe(true);
    expect(isScannedSource("src/components/a.test.tsx")).toBe(false);
    expect(isScannedSource("src/types/a.d.ts")).toBe(false);
    expect(isScannedSource("scripts/a.ts")).toBe(false);
  });

  it("fails the CLI when one catalog lacks a referenced key", () => {
    const code = {
      "src/form.tsx": [
        'const t = useTranslations("prepkit.console.work");',
        't("fields.title");',
      ].join("\n"),
    };
    const clean = fixture({ ...code });
    expect(clean.status).toBe(0);
    expect(clean.stdout).toContain("Missing-message guard passed");

    const broken = fixture(
      { ...code },
      { ar: { prepkit: { console: { work: { fields: {} } } } } },
    );
    expect(broken.status).toBe(1);
    expect(broken.stderr).toContain(
      "src/form.tsx:2: ar is missing prepkit.console.work.fields.title",
    );
  });
});

describe("createTranslator over a re-rooted catalog slice (prompt 70 P0-3)", () => {
  const index = catalogIndex(catalog);
  const source = (key: string) => `
    const t = createTranslator({
      locale,
      messages: { work: catalogs[locale].prepkit.console.work },
      namespace: "work",
    });
    t("${key}");`;

  it("resolves keys under the slice's catalog path", () => {
    expect(
      findMissingMessages(
        "src/server/email/x.ts",
        source("fields.title"),
        index,
      ),
    ).toEqual([]);
  });

  it("reports a missing key with its full catalog path", () => {
    expect(
      findMissingMessages(
        "src/server/email/x.ts",
        source("fields.gone"),
        index,
      ),
    ).toEqual([
      expect.objectContaining({
        key: "prepkit.console.work.fields.gone",
        kind: "translator call",
      }),
    ]);
  });
});
