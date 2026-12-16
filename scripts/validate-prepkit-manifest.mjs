#!/usr/bin/env node

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_MANIFEST = "quality/prepkit-source-manifest.json";
const TEST_PATH =
  /(^|\/)(?:test|tests|__tests__)(?:\/|$)|\.(?:test|spec|e2e)\.tsx?$/;
const DECLARATION_PATH = /\.d\.ts$/;
const FIXTURE_PATH =
  /(^|\/)(?:fixture|fixtures|__fixtures__)(?:\/|$)|\.(?:fixture|fixtures)\.tsx?$/;
const GENERATED_PATH =
  /(^|\/)(?:generated|__generated__)(?:\/|$)|\.generated\.tsx?$/;
const COVERAGE_IGNORE =
  /(?:istanbul|c8|v8)\s+ignore|coverage\s*ignore|ignore\s+(?:next|file)\s+for\s+coverage/i;

function displayPath(repo, target) {
  const relative = path.relative(repo, target);
  return relative && !relative.startsWith("..") ? relative : target;
}

export function entryProblem(entry) {
  if (typeof entry !== "string" || entry.length === 0) {
    return "entries must be non-empty strings";
  }
  if (entry.includes("\\")) {
    return "paths must use repo-relative POSIX separators";
  }
  if (
    path.posix.isAbsolute(entry) ||
    entry === "src" ||
    entry.split("/").some((segment) => segment === ".." || segment === ".")
  ) {
    return "paths must be normalized and repo-relative";
  }
  if (!entry.startsWith("src/")) {
    return "paths must be inside src/";
  }
  if (DECLARATION_PATH.test(entry)) {
    return "declaration files are not production sources";
  }
  if (TEST_PATH.test(entry)) {
    return "test files are not production sources";
  }
  if (FIXTURE_PATH.test(entry)) {
    return "fixture files are not production sources";
  }
  if (GENERATED_PATH.test(entry)) {
    return "generated files are not owned production sources";
  }
  if (!/\.tsx?$/.test(entry)) {
    return "only .ts and .tsx production sources are supported";
  }
  return null;
}

function parseManifest(repo, manifestPath) {
  const absoluteManifest = path.resolve(repo, manifestPath);
  let parsed;

  try {
    parsed = JSON.parse(readFileSync(absoluteManifest, "utf8"));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `${displayPath(repo, absoluteManifest)} is missing or malformed JSON: ${detail}`,
    );
  }

  if (!Array.isArray(parsed)) {
    throw new Error(
      `${manifestPath} must contain a JSON array of source paths`,
    );
  }
  if (parsed.length === 0) {
    throw new Error(`${manifestPath} must not be empty`);
  }
  return parsed;
}

export function validateManifest({
  repo = process.cwd(),
  manifestPath = DEFAULT_MANIFEST,
} = {}) {
  const entries = parseManifest(repo, manifestPath);
  const errors = [];
  const seen = new Set();
  const sourceRoot = realpathSync(path.join(repo, "src"));

  for (const entry of entries) {
    if (typeof entry === "string") {
      if (seen.has(entry)) errors.push(`duplicate entry: ${entry}`);
      seen.add(entry);
    }

    const problem = entryProblem(entry);
    if (problem) {
      errors.push(`${JSON.stringify(entry)}: ${problem}`);
      continue;
    }

    const absolute = path.resolve(repo, entry);
    if (!existsSync(absolute)) {
      errors.push(`${entry}: source file does not exist`);
      continue;
    }
    if (!statSync(absolute).isFile()) {
      errors.push(`${entry}: path is not a regular file`);
      continue;
    }

    const realSource = realpathSync(absolute);
    if (
      realSource !== sourceRoot &&
      !realSource.startsWith(`${sourceRoot}${path.sep}`)
    ) {
      errors.push(`${entry}: source resolves outside src/`);
      continue;
    }

    if (COVERAGE_IGNORE.test(readFileSync(realSource, "utf8"))) {
      errors.push(`${entry}: coverage-ignore directives are prohibited`);
    }
  }

  const sorted = [...entries].sort((left, right) =>
    String(left).localeCompare(String(right)),
  );
  if (entries.some((entry, index) => entry !== sorted[index])) {
    errors.push("entries must be sorted in ascending repo-relative path order");
  }

  if (errors.length > 0) throw new Error(errors.join("\n"));
  return entries;
}

function parseArguments(argv) {
  let manifestPath = DEFAULT_MANIFEST;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--") continue;
    if (argument === "--manifest") {
      manifestPath = argv[index + 1];
      if (!manifestPath) throw new Error("--manifest requires a path");
      index += 1;
    } else {
      throw new Error(`unknown argument: ${argument}`);
    }
  }
  return { manifestPath };
}

function main() {
  try {
    const entries = validateManifest(parseArguments(process.argv.slice(2)));
    console.log(
      `PrepKit manifest: ${entries.length} production source(s) valid.`,
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`PrepKit manifest: invalid\n${detail}`);
    process.exitCode = 1;
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : null;
if (invokedPath === fileURLToPath(import.meta.url)) main();
