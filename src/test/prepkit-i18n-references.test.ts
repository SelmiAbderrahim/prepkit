// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const scratch: string[] = [];
afterEach(() => {
  for (const directory of scratch.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

function audit(code: string, messages: Record<string, string>) {
  const directory = mkdtempSync(path.join(tmpdir(), "prepkit-i18n-"));
  scratch.push(directory);
  mkdirSync(path.join(directory, "src"));
  mkdirSync(path.join(directory, "messages"));
  writeFileSync(path.join(directory, "src/example.tsx"), code);
  for (const locale of ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"])
    writeFileSync(
      path.join(directory, `messages/${locale}.json`),
      JSON.stringify({ prepkit: { example: messages } }),
    );
  return spawnSync(
    process.execPath,
    [path.resolve("scripts/check-prepkit-i18n.mjs"), "--check=references"],
    { cwd: directory, encoding: "utf8" },
  );
}

describe("translation reference gate", () => {
  it("recognizes parenthesized server translators without accepting unused siblings", () => {
    const code = `const t = (await getTranslations({locale, namespace: "prepkit.example"})) as unknown as Translator;
      t("more");`;
    expect(audit(code, { more: "More" }).status).toBe(0);
    const unused = audit(code, { more: "More", stale: "Unused" });
    expect(unused.status).toBe(1);
    expect(unused.stderr).toContain(
      "unreferenced catalog key prepkit.example.stale",
    );
  });

  it("validates every closed state-union key, including missing translations", () => {
    const code = `const k = useTranslations("prepkit.example");
      const [outcome, setOutcome] = useState<"pasted" | "pasteFailed" | null>(null);
      outcome ? k(outcome) : null;`;
    expect(
      audit(code, { pasted: "Pasted", pasteFailed: "Failed" }).status,
    ).toBe(0);
    const missing = audit(code, { pasted: "Pasted" });
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain(
      "references missing prepkit.example.pasteFailed",
    );
  });

  it("does not treat arbitrary string state as a bounded translation lookup", () => {
    const result = audit(
      `const k = useTranslations("prepkit.example");
       const [outcome, setOutcome] = useState<"pasted" | string | null>(null);
       k(outcome);`,
      { pasted: "Pasted" },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      "unreferenced catalog key prepkit.example.pasted",
    );
  });
});
