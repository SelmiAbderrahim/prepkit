import { spawnSync } from "node:child_process";
// @vitest-environment node
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const roots: string[] = [];
const script = path.resolve("scripts/guard-interview-secrets.mjs");

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function fixture(
  extra: string,
  browser = path.resolve("src/lib/prepkit/interview-browser.ts"),
) {
  const root = mkdtempSync(path.join(tmpdir(), "prepkit28-secret-guard-"));
  roots.push(root);
  mkdirSync(path.join(root, "src/lib/prepkit"), { recursive: true });
  cpSync(browser, path.join(root, "src/lib/prepkit/interview-browser.ts"));
  writeFileSync(path.join(root, "src/bad.ts"), extra);
  return spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
}

describe("interview credential static guard", () => {
  it("passes the production tree", () => {
    const result = spawnSync(process.execPath, [script], { encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("credential boundary guard passed");
  });

  it.each([
    "const providerKey = 'synthetic'; console.log(providerKey);",
    "const providerCredential = 'synthetic'; database.insert(providerCredential);",
  ])(
    "rejects credential identifiers outside the browser boundary",
    (source) => {
      const result = fixture(source);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        "credential identifier outside browser transport",
      );
    },
  );

  it.each([
    'import { generateText } from "ai";',
    'import type { UIMessage } from "ai";',
    'import { createOpenAI } from "@ai-sdk/openai";',
    'import { useChat } from "@ai-sdk/react";',
    'import { experimental } from "ai/internal";',
    'export { streamText } from "ai";',
    'export const load = () => import("@ai-sdk/anthropic");',
    'const sdk = require("ai");',
    'type Message = import("ai").UIMessage;',
  ])("rejects the AI SDK outside the browser transport: %s", (source) => {
    const result = fixture(source);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("AI SDK import outside browser transport");
  });

  it("does not confuse the AI SDK with other modules", () => {
    const result = fixture(
      'import { a } from "./ai"; import b from "ai-round"; import c from "@/lib/ai"; export { a, b, c };',
    );
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  it("rejects browser persistence/log/trace sinks", () => {
    const browser = mkdtempSync(path.join(tmpdir(), "prepkit28-browser-"));
    roots.push(browser);
    const file = path.join(browser, "browser.ts");
    writeFileSync(
      file,
      [
        'const providerKey = "synthetic";',
        "console.log(providerKey);",
        'const safety = [\'redirect: "error"\', \'credentials: "omit"\', "isEnabled: false", "recordInputs: false", "recordOutputs: false", \'typeof window === "undefined"\'];',
      ].join("\n"),
    );
    const result = fixture("export {};", file);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("prohibited sink");
  });

  describe("opt-in tab vault exception", () => {
    const markers =
      'const safety = [\'redirect: "error"\', \'credentials: "omit"\', "isEnabled: false", "recordInputs: false", "recordOutputs: false", \'typeof window === "undefined"\'];';
    function browserFixture(body: string) {
      const dir = mkdtempSync(path.join(tmpdir(), "prepkit-vault-"));
      roots.push(dir);
      const file = path.join(dir, "browser.ts");
      writeFileSync(file, [body, markers].join("\n"));
      return fixture("export {};", file);
    }

    it("allows sessionStorage only inside tabVault* with the literal keys", () => {
      const result = browserFixture(
        [
          'function tabVaultWrite(v: string) { window.sessionStorage.setItem("prepkit.byok.tab", v); }',
          'function tabVaultRead() { return window.sessionStorage.getItem("prepkit.byok.pkce"); }',
          'function tabVaultClear() { window.sessionStorage.removeItem("prepkit.byok.tab"); }',
        ].join("\n"),
      );
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
    });

    it.each([
      [
        "a call outside a tabVault function",
        'function keep(v: string) { window.sessionStorage.setItem("prepkit.byok.tab", v); }',
      ],
      [
        "another storage key",
        'function tabVaultWrite(v: string) { window.sessionStorage.setItem("prepkit.other", v); }',
      ],
      [
        "a computed key",
        'const name = "prepkit.byok.tab"; function tabVaultWrite(v: string) { window.sessionStorage.setItem(name, v); }',
      ],
      [
        "localStorage",
        'function tabVaultWrite(v: string) { window.localStorage.setItem("prepkit.byok.tab", v); }',
      ],
      [
        "an aliased storage object",
        'function tabVaultWrite(v: string) { const s = window.sessionStorage; s.setItem("prepkit.byok.tab", v); }',
      ],
      [
        "a nested arrow inside a tabVault function",
        'function tabVaultWrite(v: string) { [v].forEach((x) => window.sessionStorage.setItem("prepkit.byok.tab", x)); }',
      ],
    ])("rejects %s", (_name, body) => {
      const result = browserFixture(body);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("prohibited sink");
    });
  });
});
