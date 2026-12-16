#!/usr/bin/env node

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const locales = ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"];
const repo = process.cwd();
const checks = new Set(
  process.argv
    .slice(2)
    .flatMap((arg) =>
      arg.startsWith("--check=") ? arg.slice(8).split(",") : [],
    ),
);
if (checks.size === 0) checks.add("all");

const catalogs = Object.fromEntries(
  locales.map((locale) => [
    locale,
    JSON.parse(
      readFileSync(path.join(repo, `messages/${locale}.json`), "utf8"),
    ),
  ]),
);

function leaves(value, prefix = "", output = []) {
  if (Array.isArray(value)) {
    value.forEach((child, index) =>
      leaves(child, `${prefix}.${index}`, output),
    );
  } else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value))
      leaves(child, prefix ? `${prefix}.${key}` : key, output);
  } else output.push([prefix, value]);
  return output;
}

function fail(title, problems) {
  if (problems.length === 0) return;
  throw new Error(
    `${title}\n${problems.map((item) => `- ${item}`).join("\n")}`,
  );
}

function messageArguments(value) {
  if (typeof value !== "string") return [];
  return [...value.matchAll(/\{([A-Za-z][A-Za-z0-9_]*)\s*(?:,|\})/g)]
    .map((match) => match[1])
    .sort();
}

function parity() {
  const source = new Map(leaves(catalogs.en));
  const problems = [];
  for (const locale of locales.slice(1)) {
    const target = new Map(leaves(catalogs[locale]));
    for (const key of source.keys())
      if (!target.has(key)) problems.push(`${locale} is missing ${key}`);
    for (const key of target.keys())
      if (!source.has(key)) problems.push(`${locale} has extra key ${key}`);
    for (const [key, value] of source) {
      const translated = target.get(key);
      if (typeof value === "string" && typeof translated === "string") {
        const expected = messageArguments(value).join(",");
        const actual = messageArguments(translated).join(",");
        if (expected !== actual)
          problems.push(
            `${locale}.${key} arguments [${actual}] != [${expected}]`,
          );
        if (!translated.trim()) problems.push(`${locale}.${key} is empty`);
        if (
          key.startsWith("prepkit.") &&
          value.length > 24 &&
          value === translated &&
          !key.includes(".licenseNames.") &&
          !/\.changelog\.sections\.\d+\.heading$/.test(key)
        )
          problems.push(`${locale}.${key} copies long English prose`);
      }
    }
  }
  fail("Locale parity failed", problems);
  console.log(
    `Locale parity: ${source.size} leaf keys align across ${locales.length} catalogs with ICU argument parity.`,
  );
}

function walk(directory, output = []) {
  for (const name of readdirSync(directory)) {
    const target = path.join(directory, name);
    const stat = statSync(target);
    if (stat.isDirectory()) walk(target, output);
    else output.push(target);
  }
  return output;
}

const isTest = (file) =>
  /(?:^|\/)(?:test|tests|__tests__)(?:\/|$)|\.(?:test|spec|e2e)\.tsx?$/.test(
    file,
  );

function productionSources() {
  return walk(path.join(repo, "src"))
    .filter(
      (file) =>
        /\.tsx?$/.test(file) && !isTest(file) && !file.endsWith(".d.ts"),
    )
    .map((file) => ({
      file: path.relative(repo, file).split(path.sep).join("/"),
      text: readFileSync(file, "utf8"),
    }));
}

function hardcoded() {
  const scope = productionSources().filter(({ file }) =>
    /^(?:src\/components\/prepkit\/|src\/app\/\[locale\]\/\(prepkit\)\/|src\/app\/llms\.txt\/|src\/server\/prepkit\/|src\/server\/trpc\/routers\/(?:account|company-questions|growth|ingestion|interview|legal-reports|listings|members|registries|roadmaps|submissions)\.tsx?$|src\/server\/email\/templates\/(?:newsletter|submission)\.ts$)/.test(
      file,
    ),
  );
  const problems = [];
  for (const { file, text } of scope) {
    if (file.endsWith(".tsx")) {
      for (const match of text.matchAll(/>([^<{\n]*[A-Za-z][^<{\n]*)</g)) {
        const value = match[1].trim();
        if (/^[A-Za-z][A-Za-z .,!?'-]*$/.test(value) && value !== "Promise")
          problems.push(`${file}: JSX text ${JSON.stringify(value)}`);
      }
      for (const match of text.matchAll(
        /\b(?:aria-label|alt|placeholder)=["']([^"']*[A-Za-z][^"']*)["']/g,
      ))
        if (match[1] !== "blur" && !match[1].includes("${"))
          problems.push(
            `${file}: literal accessible copy ${JSON.stringify(match[1])}`,
          );
    }
    if (
      /new\s+TRPCError\s*\(\s*\{[\s\S]{0,240}?message:\s*["'][A-Za-z]/.test(
        text,
      )
    )
      problems.push(`${file}: literal tRPC error message`);
  }
  const manifest = path.join(repo, "public/site.webmanifest");
  if (existsSync(manifest))
    problems.push("public/site.webmanifest bypasses localized manifest routes");
  const llms = readFileSync(
    path.join(repo, "src/app/llms.txt/route.ts"),
    "utf8",
  );
  for (const phrase of [
    "A curated directory of software-engineering",
    "Public resources and source credits",
    "Sources and reuse",
    "Current policies",
    "Qualified pages in all eight",
  ])
    if (llms.includes(phrase)) problems.push(`llms.txt hard-codes ${phrase}`);
  fail("Hard-coded user-facing string scan failed", problems);
  console.log(
    `Hard-coded string scan: ${scope.length} PrepKit production files clean.`,
  );
}

function glossary() {
  const file = readFileSync(
    path.join(repo, "quality/translation-glossary.md"),
    "utf8",
  );
  const required = [
    "listing",
    "directory",
    "roadmap",
    "node",
    "progress",
    "favorite",
    "company guide",
    "question bank",
    "BYOK",
    "provider key",
    "mock interview",
    "rubric",
    "attribution",
    "license",
    "share-alike",
    "link-only",
    "submission",
    "badge",
    // Prompt 65: the FDE job title decision is part of the contract.
    "Forward Deployed Engineer",
  ];
  const rows = new Map(
    [...file.matchAll(/^\| ([^|]+?) \|(.+)\|$/gm)].map((match) => [
      match[1].trim(),
      match[2].split("|").map((cell) => cell.trim()),
    ]),
  );
  const problems = [];
  for (const concept of required) {
    const cells = rows.get(concept);
    if (!cells) problems.push(`missing glossary term ${concept}`);
    else if (cells.length !== 8 || cells.some((cell) => !cell))
      problems.push(`${concept} must have eight non-empty translations`);
  }
  for (const phrase of [
    "Qualified human-review flags",
    "leaves the browser only",
    "policies change quickly",
    "Native legal review",
  ])
    if (!file.includes(phrase))
      problems.push(`missing glossary contract: ${phrase}`);

  const prepkitStrings = locales.flatMap((locale) =>
    leaves(catalogs[locale].prepkit, `messages/${locale}.json:prepkit`).map(
      ([key, value]) => [key, value],
    ),
  );
  for (const [key, value] of prepkitStrings)
    if (typeof value === "string" && /[—–]/.test(value))
      problems.push(`${key} contains an em/en dash after Humanizer pass`);
  fail("Glossary or Humanizer consistency failed", problems);
  console.log(
    `Glossary consistency: ${required.length} approved concepts, review flags, fixed meanings, and Humanizer punctuation pass.`,
  );
}

function references() {
  const sources = productionSources();
  const source = new Map(leaves(catalogs.en.prepkit, "prepkit"));
  const exact = new Set();
  const prefixes = new Set();
  const referenced = [];

  for (const { file, text } of sources) {
    for (const match of text.matchAll(
      /["'`]((?:prepkit\.)[A-Za-z0-9_.-]+)["'`]/g,
    )) {
      if (source.has(match[1])) {
        exact.add(match[1]);
        referenced.push([match[1], file]);
      }
    }
    for (const match of text.matchAll(/\.prepkit((?:\.[A-Za-z0-9_-]+)+)/g))
      prefixes.add(`prepkit${match[1]}.`);

    const bindings = [];
    const patterns = [
      /\b(?:const|let)\s+(\w+)\s*=\s*(?:\(\s*)*(?:await\s+)?getTranslations\(\s*\{[^)]{0,400}?namespace:\s*["']([^"']+)["'][^)]{0,400}?\}\s*\)/g,
      /\b(?:const|let)\s+(\w+)\s*=\s*(?:\(\s*)*(?:await\s+)?getTranslations\(\s*["']([^"']+)["']\s*\)/g,
      /\b(?:const|let)\s+(\w+)\s*=\s*(?:\(\s*)*useTranslations\(\s*["']([^"']+)["']\s*\)/g,
    ];
    for (const pattern of patterns)
      for (const match of text.matchAll(pattern))
        bindings.push([match[1], match[2]]);

    // Only closed string-literal state unions are enumerable. A general
    // string state must not bless an entire translation namespace.
    const stateKeys = new Map();
    for (const match of text.matchAll(
      /\bconst\s*\[\s*(\w+)\s*,[^\]]+\]\s*=\s*useState\s*<([^>]+)>/g,
    )) {
      const members = match[2].split("|").map((part) => part.trim());
      if (
        members.every((part) =>
          /^(?:"[^"\n]+"|'[^'\n]+'|null|undefined)$/.test(part),
        )
      )
        stateKeys.set(
          match[1],
          members
            .filter((part) => /^["']/.test(part))
            .map((part) => part.slice(1, -1)),
        );
    }

    const byName = new Map();
    for (const binding of bindings) {
      const group = byName.get(binding[0]) ?? [];
      group.push(binding);
      byName.set(binding[0], group);
    }
    for (const [name, namedBindings] of byName) {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const calls = new RegExp(
        `\\b${escaped}(?:\\.(?:has|rich|raw|markup))?\\(\\s*(["'])([^"']+)\\1`,
        "g",
      );
      for (const match of text.matchAll(calls)) {
        const candidates = namedBindings
          .map(([, namespace]) => `${namespace}.${match[2]}`)
          .filter((key) => source.has(key));
        for (const key of candidates) {
          exact.add(key);
          referenced.push([key, file]);
        }
        if (namedBindings.length === 1 && candidates.length === 0) {
          const key = `${namedBindings[0][1]}.${match[2]}`;
          referenced.push([key, file]);
        }
      }
      const stateCalls = new RegExp(`\\b${escaped}\\(\\s*(\\w+)\\s*\\)`, "g");
      for (const match of text.matchAll(stateCalls)) {
        for (const value of stateKeys.get(match[1]) ?? []) {
          for (const [, namespace] of namedBindings) {
            const key = `${namespace}.${value}`;
            exact.add(key);
            referenced.push([key, file]);
          }
        }
      }
      const templates = new RegExp(
        `\\b${escaped}(?:\\.(?:has|rich|raw|markup))?\\(\\s*\\\`([^\\\`]*)\\$\\{`,
        "g",
      );
      for (const match of text.matchAll(templates))
        for (const [, namespace] of namedBindings) {
          const prefix = `${namespace}.${match[1]}`;
          if ([...source.keys()].some((key) => key.startsWith(prefix)))
            prefixes.add(prefix);
        }
    }
  }

  // Catalog projections are deliberately bounded and their owning functions
  // are covered: submission/newsletter emails, durable legacy documents, and
  // locale-aware install metadata consume complete subtrees.
  for (const prefix of [
    "prepkit.submissions.",
    "prepkit.submissions.emails.",
    "prepkit.attribution.licenseNames.",
    "prepkit.ingestion.",
    "prepkit.interview.errors.",
    "prepkit.ui.filters.",
    "prepkit.ui.dialog.",
    "prepkit.member.dashboard.",
    "prepkit.member.plan.",
    "prepkit.console.",
    "prepkit.detail.facts.",
    "prepkit.growth.newsletter.",
    "prepkit.growth.confirm.",
    "prepkit.growth.preferences.",
    "prepkit.growth.status.",
    "prepkit.growth.badge.",
    "prepkit.growth.dashboard.",
    "prepkit.growth.emails.",
    "prepkit.landing.meta.description",
    "prepkit.seo.llms.",
  ])
    prefixes.add(prefix);
  for (const key of [
    "prepkit.brand.alt.identity",
    "prepkit.detail.questionDetails",
    "prepkit.practice.ready",
    "prepkit.practice.finished",
    "prepkit.seo.removedTitle",
    "prepkit.seo.removedBody",
  ])
    exact.add(key);

  const hasLeaf = (key) => source.has(key);
  const problems = [];
  for (const [key, owner] of referenced) {
    if (!key.startsWith("prepkit.")) continue;
    if (
      !hasLeaf(key) &&
      ![...source.keys()].some((leaf) => leaf.startsWith(`${key}.`))
    )
      problems.push(`${owner} references missing ${key}`);
  }
  const used = (key) =>
    exact.has(key) ||
    [...prefixes].some((prefix) =>
      prefix.endsWith(".") ? key.startsWith(prefix) : key === prefix,
    );
  for (const key of source.keys())
    if (!used(key)) problems.push(`unreferenced catalog key ${key}`);

  fail("Catalog reference audit failed", problems);
  console.log(
    `Catalog references: ${source.size} PrepKit leaf keys are owned; ${referenced.length} exact lookups and ${prefixes.size} bounded dynamic/projection prefixes validated.`,
  );
}

const runners = { parity, hardcoded, glossary, references };
try {
  for (const [name, run] of Object.entries(runners))
    if (checks.has("all") || checks.has(name)) run();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
