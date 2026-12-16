// @vitest-environment node
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  findViolations,
  valueSpecifiers,
} from "../../../scripts/guard-client-boundary.mjs";

const fixtureDir = path.join(
  process.cwd(),
  "src",
  "test",
  ".client-boundary-fixture",
);

afterEach(() => rmSync(fixtureDir, { recursive: true, force: true }));

describe("client/server boundary guard", () => {
  it("extracts value, bare, export, and dynamic imports but ignores erased types", () => {
    expect(
      valueSpecifiers(`
      import type { A } from "./types";
      import { type B, value } from "./mixed";
      import { type C } from "./only-types";
      import "./side-effect";
      export { thing } from "./exported";
      const lazy = import("./dynamic");
    `),
    ).toEqual(["./mixed", "./side-effect", "./exported", "./dynamic"]);
  });

  it("passes a client graph containing only client-safe value imports", () => {
    mkdirSync(fixtureDir, { recursive: true });
    const leaf = path.join(fixtureDir, "leaf.ts");
    const client = path.join(fixtureDir, "client.tsx");
    writeFileSync(leaf, "export const safe = true;\n");
    writeFileSync(
      client,
      `'use client';\nimport { safe } from "./leaf";\nexport { safe };\n`,
    );
    expect(findViolations([client, leaf])).toEqual([]);
  });

  it.each([
    [
      "@/server/prepkit/shell-viewer",
      /reaches src\/server\/prepkit\/shell-viewer\.ts/,
    ],
    ["server-only", /imports server-only/],
    ["next/headers", /imports next\/headers/],
  ] as const)("rejects client import %s", (specifier, reason) => {
    mkdirSync(fixtureDir, { recursive: true });
    const client = path.join(fixtureDir, "client.tsx");
    writeFileSync(client, `'use client';\nimport "${specifier}";\n`);
    expect(findViolations([client])).toEqual([
      expect.objectContaining({
        entry: client,
        reason: expect.stringMatching(reason),
      }),
    ]);
  });
});
