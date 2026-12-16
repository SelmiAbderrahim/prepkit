#!/usr/bin/env node
/**
 * Placeholder copy guard (prompt 61, P1.3). Build-blocking.
 *
 * Fails when user-facing copy still carries a `TODO:` marker:
 *
 *   - every string value of every `messages/<locale>.json` catalog, reported
 *     as `messages/<locale>.json: <full.key.path>`;
 *   - application-authored rendered copy in `src/`: string literals,
 *     template literal text and JSX text in production `.ts`/`.tsx` files,
 *     reported as `<file>:<line>`.
 *
 * Comments are not copy and are never scanned (the TypeScript scanner only
 * visits literal and JSX text nodes). Tests, test helpers, fixtures and
 * type declarations are skipped, and so is anything outside `src/` and
 * `messages/` (scripts, docs, prompts, licensed source data). The match is
 * case-sensitive: Spanish "todo" means "all". It accepts the French spaced
 * colon and the full-width colon used in Chinese and Japanese.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

export const PLACEHOLDER_PATTERN = /\bTODO\s*[:：]/;

/** Every string leaf that carries a placeholder, with its full key path. */
export function findCatalogPlaceholders(catalog, locale) {
  const found = [];
  const visit = (value, trail) => {
    if (typeof value === "string") {
      if (PLACEHOLDER_PATTERN.test(value))
        found.push({ locale, key: trail.join(".") });
    } else if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value))
        visit(child, [...trail, key]);
    }
  };
  visit(catalog, []);
  return found;
}

/** Production application source only; posix-style relative paths. */
export function isScannedSource(file) {
  const posix = file.split(path.sep).join("/");
  return (
    /\.tsx?$/.test(posix) &&
    !/\.d\.ts$/.test(posix) &&
    !/\.(test|spec)\.tsx?$/.test(posix) &&
    !/(^|\/)src\/test\//.test(posix) &&
    !/(^|\/)(fixtures?|__fixtures__|__mocks__)\//.test(posix)
  );
}

/** Literal and JSX text nodes holding a placeholder, with 1-based lines. */
export function findSourcePlaceholders(file, source) {
  const tree = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found = [];
  const visit = (node) => {
    if (
      (ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node) ||
        ts.isJsxText(node)) &&
      PLACEHOLDER_PATTERN.test(node.text)
    ) {
      const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree));
      found.push({ file, line: line + 1 });
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry !== "node_modules") walk(full, out);
    } else out.push(full);
  }
  return out;
}

/** All violations under `root`, as printable `location: detail` lines. */
export function scan(root = process.cwd()) {
  const problems = [];
  const catalogs = path.join(root, "messages");
  const files = existsSync(catalogs)
    ? readdirSync(catalogs).filter((name) => name.endsWith(".json"))
    : [];
  for (const name of files.sort()) {
    const relative = `messages/${name}`;
    let catalog;
    try {
      catalog = JSON.parse(readFileSync(path.join(catalogs, name), "utf8"));
    } catch {
      problems.push(`${relative}: catalog is not valid JSON`);
      continue;
    }
    for (const item of findCatalogPlaceholders(
      catalog,
      name.replace(/\.json$/, ""),
    ))
      problems.push(`${relative}: ${item.key}`);
  }
  for (const file of walk(path.join(root, "src"))) {
    const relative = path.relative(root, file).split(path.sep).join("/");
    if (!isScannedSource(relative)) continue;
    for (const item of findSourcePlaceholders(
      relative,
      readFileSync(file, "utf8"),
    ))
      problems.push(`${item.file}:${item.line}: rendered copy`);
  }
  return problems;
}

const invokedDirectly =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(new URL(import.meta.url).pathname);

if (invokedDirectly) {
  const problems = scan();
  if (problems.length > 0) {
    for (const problem of problems)
      console.error(`placeholder copy (TODO:): ${problem}`);
    process.exit(1);
  }
  console.log("Placeholder copy guard passed: no TODO: in catalogs or copy.");
}
