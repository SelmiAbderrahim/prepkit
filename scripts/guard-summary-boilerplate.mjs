#!/usr/bin/env node
/**
 * Summary boilerplate guard (prompt 64 P1-4). Build-blocking; part of the
 * placeholder-copy family.
 *
 * A reviewed listing summary that starts with a generic sentence from
 * `quality/summary-boilerplate.json` ("A reading reference for preparing
 * technical explanations.") says nothing about its resource. Such a record
 * must wait in `data/prepkit-seed/listing-summary-rewrite-queue.json`
 * (where the page hides the sentence) until an editor writes a specific
 * summary. The guard fails on:
 *
 *   - a generic summary, in any locale, whose record is not queued;
 *   - a queued record whose summaries are no longer generic, or that no
 *     longer exists (the queue entry must be removed with the rewrite).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const identity = (entry) => `${entry.sourceId}\u0000${entry.sourceKey}`;

/** Locales whose summary starts with one of that locale's sentences. */
export function boilerplateLocales(editorial, sentences) {
  const locales = editorial?.locales ?? {};
  return Object.keys(locales)
    .filter((locale) => {
      const summary = String(locales[locale]?.summary ?? "").trim();
      return (sentences[locale] ?? []).some((sentence) =>
        summary.startsWith(sentence),
      );
    })
    .sort();
}

export function summaryBoilerplateProblems({ sentences, editorial, queue }) {
  const problems = [];
  const queued = new Map(
    queue.entries.map((entry) => [identity(entry), entry]),
  );
  const seen = new Set();
  for (const entry of editorial.entries) {
    const key = identity(entry);
    seen.add(key);
    const locales = boilerplateLocales(entry.editorial, sentences);
    if (locales.length && !queued.has(key))
      problems.push(
        `generic summary not queued: ${entry.sourceId} ${entry.sourceKey} (${locales.join(", ")})`,
      );
    if (!locales.length && queued.has(key))
      problems.push(
        `queued summary is no longer generic, remove it from the queue: ${entry.sourceId} ${entry.sourceKey}`,
      );
  }
  for (const [key, entry] of queued)
    if (!seen.has(key))
      problems.push(
        `queued record has no reviewed editorial: ${entry.sourceId} ${entry.sourceKey}`,
      );
  return problems;
}

function main(root) {
  const read = (file) =>
    JSON.parse(readFileSync(path.join(root, file), "utf8"));
  const problems = summaryBoilerplateProblems({
    sentences: read("quality/summary-boilerplate.json").sentences,
    editorial: read("data/prepkit-seed/listing-editorial.json"),
    queue: read("data/prepkit-seed/listing-summary-rewrite-queue.json"),
  });
  if (problems.length) {
    console.error("Summary boilerplate guard failed");
    for (const problem of problems) console.error(`- ${problem}`);
    process.exit(1);
  }
  const queue = read("data/prepkit-seed/listing-summary-rewrite-queue.json");
  console.log(
    `Summary boilerplate guard: no unqueued generic summary; ${queue.entries.length} record(s) wait for an editor's rewrite.`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main(process.env.PREPKIT_GUARD_ROOT ?? process.cwd());
