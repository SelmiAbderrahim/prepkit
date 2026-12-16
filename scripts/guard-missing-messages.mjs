#!/usr/bin/env node
// Fails the build when production source looks up a translation key that no
// catalog defines. next-intl renders a missing key as its raw dotted path
// (for example `prepkit.console.work.fields.publisher`), so this gate catches
// the bug before a page ships. It resolves every statically readable lookup:
// translator calls bound to a literal namespace, template-literal prefixes,
// and full dotted key literals. Each key must exist in all eight catalogs.

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

export const LOCALES = ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"];

/** Leaf keys and intermediate namespaces of one catalog. */
export function catalogIndex(catalog) {
  const leaves = new Set();
  const nodes = new Set();
  const visit = (value, prefix) => {
    // next-intl resolves array items by index, as in `sections.1.body`.
    if (value && typeof value === "object") {
      if (prefix) nodes.add(prefix);
      for (const [key, child] of Object.entries(value))
        visit(child, prefix ? `${prefix}.${key}` : key);
    } else if (prefix) leaves.add(prefix);
  };
  visit(catalog, "");
  const roots = new Set(
    catalog && typeof catalog === "object" ? Object.keys(catalog) : [],
  );
  return { leaves, nodes, roots };
}

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const lineOf = (source, index) => source.slice(0, index).split("\n").length;
const join = (namespace, key) => (namespace ? `${namespace}.${key}` : key);

const BINDINGS = [
  /\b(?:const|let)\s+(\w+)\s*=\s*(?:\(\s*)*(?:await\s+)?getTranslations\(\s*\{[^)]{0,400}?namespace:\s*["']([^"']+)["'][^)]{0,400}?\}\s*\)/g,
  /\b(?:const|let)\s+(\w+)\s*=\s*(?:\(\s*)*(?:await\s+)?getTranslations\(\s*["']([^"']+)["']\s*\)/g,
  /\b(?:const|let)\s+(\w+)\s*=\s*(?:\(\s*)*useTranslations\(\s*["']([^"']+)["']\s*\)/g,
];

const CREATE_TRANSLATOR =
  /\b(?:const|let)\s+(\w+)\s*=\s*createTranslator\(\s*\{[^}]{0,400}?messages:\s*\{\s*(\w+):\s*[^\s,}]*?\.(prepkit(?:\.[\w$]+)+)\s*,?\s*\}[^)]{0,400}?namespace:\s*["']([^"']+)["']/g;

/**
 * Every statically resolvable lookup in one source file that the catalog
 * index cannot satisfy. `t.has(...)` is a guard, not a lookup, and is skipped.
 */
export function findMissingMessages(file, source, index) {
  const problems = [];
  const report = (at, key, kind) =>
    problems.push({ file, line: lineOf(source, at), key, kind });

  const byName = new Map();
  const bind = (name, namespace) => {
    const group = byName.get(name) ?? [];
    if (!group.includes(namespace)) group.push(namespace);
    byName.set(name, group);
  };
  for (const pattern of BINDINGS)
    for (const match of source.matchAll(pattern)) bind(match[1], match[2]);
  // Prompt 70 P0-3: `createTranslator` over a re-rooted slice of a catalog,
  // as emails and feeds use it: `messages: { drill: c.prepkit.a.drill },
  // namespace: "drill"` looks keys up under `prepkit.a.drill`.
  for (const match of source.matchAll(CREATE_TRANSLATOR)) {
    const [, name, alias, catalogPath, namespace] = match;
    if (namespace === alias || namespace.startsWith(`${alias}.`))
      bind(name, `${catalogPath}${namespace.slice(alias.length)}`);
  }

  for (const [name, namespaces] of byName) {
    const id = escapeRegExp(name);
    const calls = new RegExp(
      `\\b${id}(\\.(?:rich|raw|markup))?\\(\\s*(["'])([^"'\\n]+)\\2`,
      "g",
    );
    for (const match of source.matchAll(calls)) {
      const raw = match[1] === ".raw";
      const found = namespaces.some((namespace) => {
        const key = join(namespace, match[3]);
        return index.leaves.has(key) || (raw && index.nodes.has(key));
      });
      if (!found)
        report(match.index, join(namespaces[0], match[3]), "translator call");
    }
    const templates = new RegExp(
      `\\b${id}(?:\\.(?:has|rich|raw|markup))?\\(\\s*\`([^\`$]+)\\$\\{`,
      "g",
    );
    for (const match of source.matchAll(templates)) {
      const found = namespaces.some((namespace) => {
        const prefix = join(namespace, match[1]);
        for (const key of index.leaves) if (key.startsWith(prefix)) return true;
        return false;
      });
      if (!found)
        report(match.index, join(namespaces[0], match[1]), "dynamic prefix");
    }
  }

  // Full dotted keys stored for a later lookup, such as registry `nameKey`
  // fields. Rate-limit buckets, storage keys and event names share the dotted
  // shape, so only camelCase message-key fields are checked.
  for (const match of source.matchAll(
    /\b[a-z]\w*Key\??\s*:\s*(["'`])([A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)+)\1/g,
  )) {
    const key = match[2];
    if (!index.leaves.has(key) && !index.nodes.has(key))
      report(match.index, key, "key literal");
  }
  return problems;
}

const isTest = (file) =>
  /(?:^|\/)(?:test|tests|__tests__)(?:\/|$)|\.(?:test|spec|e2e)\.tsx?$/.test(
    file,
  );

/** Production TypeScript under `src/`, excluding tests and declarations. */
export const isScannedSource = (file) =>
  file.startsWith("src/") &&
  /\.tsx?$/.test(file) &&
  !file.endsWith(".d.ts") &&
  !isTest(file);

function walk(directory, output = []) {
  let names;
  try {
    names = readdirSync(directory);
  } catch {
    return output;
  }
  for (const name of names) {
    const target = path.join(directory, name);
    if (statSync(target).isDirectory()) walk(target, output);
    else output.push(target);
  }
  return output;
}

/** Problems for the tree at `root`; empty when every lookup resolves. */
export function scan(root = process.cwd()) {
  const problems = [];
  const indexes = [];
  for (const locale of LOCALES) {
    try {
      const catalog = JSON.parse(
        readFileSync(path.join(root, `messages/${locale}.json`), "utf8"),
      );
      indexes.push([locale, catalogIndex(catalog)]);
    } catch {
      problems.push(`messages/${locale}.json: catalog is missing or invalid`);
    }
  }
  if (indexes.length === 0) return problems;
  for (const file of walk(path.join(root, "src")).sort()) {
    const relative = path.relative(root, file).split(path.sep).join("/");
    if (!isScannedSource(relative)) continue;
    const source = readFileSync(file, "utf8");
    for (const [locale, index] of indexes)
      for (const item of findMissingMessages(relative, source, index))
        problems.push(
          `${item.file}:${item.line}: ${locale} is missing ${item.key} (${item.kind})`,
        );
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
      console.error(`missing translation: ${problem}`);
    process.exit(1);
  }
  console.log(
    "Missing-message guard passed: every static lookup resolves in all 8 catalogs.",
  );
}
