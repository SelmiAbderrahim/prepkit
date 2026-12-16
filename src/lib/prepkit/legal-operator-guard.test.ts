// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  OPERATOR_ENV_FIELDS,
  OPTIONAL_OPERATOR_ENV_FIELDS,
  REQUIRED_OPERATOR_ENV_FIELDS,
  missingOperatorEnv,
} from "./operator-fields";

const script = path.resolve("scripts/check-prepkit-legal.mjs");
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function envFile(values: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "p62-legal-"));
  dirs.push(dir);
  const file = path.join(dir, ".env");
  writeFileSync(
    file,
    Object.entries(values)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n"),
  );
  return file;
}

function run(args: string[]) {
  // Only PATH: the developer's own PREPKIT_* values must not leak in.
  return spawnSync(process.execPath, [script, ...args], {
    cwd: process.cwd(),
    env: { PATH: process.env.PATH ?? "", NODE_ENV: "test" },
    encoding: "utf8",
  });
}

const complete = Object.fromEntries(
  Object.values(OPERATOR_ENV_FIELDS).map((key) => [key, `secret-${key}`]),
);

describe("operator legal facts deploy guard (prompt 62 P0-2)", () => {
  it("blocks a production deploy and lists every missing fact by name", () => {
    const partial = { ...complete };
    delete partial.PREPKIT_LEGAL_ENTITY;
    partial.PREPKIT_GOVERNING_LAW = "  ";
    const result = run(["--deploy-env", envFile(partial)]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Production deploy blocked");
    expect(result.stderr).toContain("PREPKIT_LEGAL_ENTITY");
    expect(result.stderr).toContain("PREPKIT_GOVERNING_LAW");
    expect(result.stderr).not.toContain("PREPKIT_LEGAL_ADDRESS");
    // Values never reach the output.
    expect(result.stderr + result.stdout).not.toContain("secret-");
  }, 60_000);

  it("names every required operator variable when none is set (prompt 70 P0-1)", () => {
    const result = run(["--deploy-env", envFile({ UNRELATED: "secret-x" })]);
    expect(result.status).toBe(1);
    for (const key of Object.values(REQUIRED_OPERATOR_ENV_FIELDS))
      expect(result.stderr).toContain(key);
    for (const key of Object.values(OPTIONAL_OPERATOR_ENV_FIELDS))
      expect(result.stderr).not.toContain(key);
    expect(result.stderr + result.stdout).not.toContain("secret-");
  }, 60_000);

  it("passes a deploy env file with every operator fact", () => {
    const result = run(["--deploy-env", envFile(complete)]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('"missingOperatorFacts":0');
  }, 60_000);

  it("passes with only the optional facts unset (prompt 71 P2.6)", () => {
    const required = Object.fromEntries(
      Object.values(REQUIRED_OPERATOR_ENV_FIELDS).map((key) => [
        key,
        `secret-${key}`,
      ]),
    );
    const result = run(["--deploy-env", envFile(required)]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('"missingOperatorFacts":0');
    expect(result.stderr + result.stdout).not.toContain("secret-");
  }, 60_000);

  it("agrees with the boot guard's list (prompt 71 P2.1)", () => {
    expect(Object.keys(OPERATOR_ENV_FIELDS)).toEqual([
      ...Object.keys(REQUIRED_OPERATOR_ENV_FIELDS),
      ...Object.keys(OPTIONAL_OPERATOR_ENV_FIELDS),
    ]);
    expect(missingOperatorEnv({})).toEqual(
      Object.values(REQUIRED_OPERATOR_ENV_FIELDS),
    );
  });

  it("only warns on the build path", () => {
    const result = run([]);
    expect(result.status).toBe(0);
    expect(result.stderr).toContain("Operator legal facts not set");
  }, 60_000);

  it("treats blank values as missing", () => {
    expect(
      missingOperatorEnv({ ...complete, PREPKIT_SUPPORT_EMAIL: " " }),
    ).toEqual(["PREPKIT_SUPPORT_EMAIL"]);
  });
});

describe("deploy preflight arguments (prompt 70 P0-1)", () => {
  it("fails when --deploy-env has no file path", () => {
    const result = run(["--deploy-env"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("--deploy-env needs an env file path");
  }, 60_000);
});
