#!/usr/bin/env node
/**
 * Static client/server boundary guard (prompt 29).
 *
 * Starts from every module under `src/` whose first statement is the
 * `"use client"` directive, follows its value imports (type-only imports are
 * erased by TypeScript and skipped), and fails when the client graph reaches:
 *
 *   - any module under `src/server/`,
 *   - `src/lib/trpc/server-caller.ts`,
 *   - any module that imports `server-only` or `next/headers`.
 *
 * It is a bounded static check over literal import specifiers, not a bundler.
 * Dynamic `import()` with a literal specifier is followed too.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const SRC = path.join(ROOT, "src");
const EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs"];
const FORBIDDEN_FILES = new Set([
  path.join(SRC, "lib", "trpc", "server-caller.ts"),
]);
const FORBIDDEN_SPECIFIERS = new Set(["server-only", "next/headers"]);

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const info = statSync(full);
    if (info.isDirectory()) walk(full, out);
    else if (/\.(tsx?|jsx?)$/.test(entry) && !/\.test\.tsx?$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

function isClientModule(source) {
  const body = stripComments(source).trimStart();
  return /^["']use client["']/.test(body);
}

const IMPORT_PATTERN =
  /(?:^|\n)\s*(?:import\s*["']([^"']+)["']|(import|export)\s+(type\s+)?([\s\S]*?)\s*from\s*["']([^"']+)["'])/g;
const DYNAMIC_IMPORT_PATTERN = /import\(\s*["']([^"']+)["']\s*\)/g;

/** Value imports only: `import type` and all-`type` specifier lists are erased. */
export function valueSpecifiers(source) {
  const result = [];
  const text = stripComments(source);
  for (const match of text.matchAll(IMPORT_PATTERN)) {
    const [, bare, , typeOnly, clause, fromSpecifier] = match;
    if (bare) {
      result.push(bare);
      continue;
    }
    if (typeOnly) continue;
    const braces = clause?.match(/^\{([\s\S]*)\}$/);
    if (braces) {
      const names = braces[1]
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
      if (names.length > 0 && names.every((name) => name.startsWith("type ")))
        continue;
    }
    result.push(fromSpecifier);
  }
  for (const match of text.matchAll(DYNAMIC_IMPORT_PATTERN)) {
    result.push(match[1]);
  }
  return result;
}

function resolve(fromFile, specifier) {
  let base;
  if (specifier.startsWith("@/")) base = path.join(SRC, specifier.slice(2));
  else if (specifier.startsWith(".")) {
    base = path.resolve(path.dirname(fromFile), specifier);
  } else return null;
  if (existsSync(base) && statSync(base).isFile()) return base;
  for (const extension of EXTENSIONS) {
    if (existsSync(base + extension)) return base + extension;
  }
  for (const extension of EXTENSIONS) {
    const index = path.join(base, `index${extension}`);
    if (existsSync(index)) return index;
  }
  return null;
}

export function findViolations(files = walk(SRC)) {
  const violations = [];
  const cache = new Map();
  const read = (file) => {
    if (!cache.has(file)) cache.set(file, readFileSync(file, "utf8"));
    return cache.get(file);
  };
  for (const entry of files.filter((file) => isClientModule(read(file)))) {
    const seen = new Set();
    const stack = [[entry, [entry]]];
    while (stack.length > 0) {
      const [file, trail] = stack.pop();
      if (seen.has(file)) continue;
      seen.add(file);
      const relative = path.relative(ROOT, file);
      if (
        file !== entry &&
        (file.startsWith(path.join(SRC, "server") + path.sep) ||
          FORBIDDEN_FILES.has(file))
      ) {
        violations.push({ entry, trail, reason: `reaches ${relative}` });
        continue;
      }
      for (const specifier of valueSpecifiers(read(file))) {
        if (FORBIDDEN_SPECIFIERS.has(specifier)) {
          violations.push({ entry, trail, reason: `imports ${specifier}` });
          continue;
        }
        const target = resolve(file, specifier);
        if (target) stack.push([target, [...trail, target]]);
      }
    }
  }
  return violations;
}

const invokedDirectly =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(new URL(import.meta.url).pathname);

if (invokedDirectly) {
  const all = walk(SRC);
  const clients = all.filter((file) =>
    isClientModule(readFileSync(file, "utf8")),
  );
  const violations = findViolations(all);
  if (violations.length > 0) {
    for (const violation of violations) {
      console.error(
        `client boundary: ${path.relative(ROOT, violation.entry)} ${violation.reason}\n  via ${violation.trail
          .map((file) => path.relative(ROOT, file))
          .join(" -> ")}`,
      );
    }
    process.exit(1);
  }
  console.log(
    `Client boundary guard: ${clients.length} client module graph(s) clean.`,
  );
}
