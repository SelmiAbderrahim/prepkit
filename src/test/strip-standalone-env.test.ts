// @vitest-environment node
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import packageJson from "../../package.json";
import {
  standaloneDirectory,
  stripStandaloneEnv,
} from "../../scripts/strip-standalone-env.mjs";

const created: string[] = [];

function bundle(files: string[]) {
  const directory = mkdtempSync(path.join(tmpdir(), "prepkit-standalone-"));
  created.push(directory);
  for (const file of files)
    writeFileSync(path.join(directory, file), "SYNTHETIC_NAME=placeholder\n");
  return directory;
}

afterEach(() => {
  for (const directory of created.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

describe("standalone bundle environment stripping (prompt 58)", () => {
  it("removes every copied .env file and keeps the server files", () => {
    const directory = bundle([
      ".env",
      ".env.local",
      ".env.production",
      "server.js",
      "package.json",
      "environment.txt",
    ]);
    expect(stripStandaloneEnv(directory)).toEqual([
      ".env",
      ".env.local",
      ".env.production",
    ]);
    expect(readdirSync(directory).sort()).toEqual([
      "environment.txt",
      "package.json",
      "server.js",
    ]);
  });

  it("is a no-op for a clean bundle and for a missing bundle", () => {
    const directory = bundle(["server.js"]);
    expect(stripStandaloneEnv(directory)).toEqual([]);
    expect(stripStandaloneEnv(path.join(directory, "absent"))).toEqual([]);
  });

  it("strips the dist dir the build used (NEXT_DIST_DIR), not only .next", () => {
    expect(standaloneDirectory({})).toBe(path.join(".next", "standalone"));
    expect(standaloneDirectory({ NEXT_DIST_DIR: ".next-p71" })).toBe(
      path.join(".next-p71", "standalone"),
    );
  });

  it("runs as the last step of the production build", () => {
    expect(packageJson.scripts.build).toMatch(
      /next build && node scripts\/strip-standalone-env\.mjs$/,
    );
  });
});
