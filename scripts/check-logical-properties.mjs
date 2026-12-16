#!/usr/bin/env node
// Prompt 70 P3-1: fail on a physical left/right utility in PrepKit paths.
// Retained legacy code is outside these roots and left alone.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { physicalUtilities } from "./lib/logical-properties.mjs";

const ROOTS = [
  "src/components/prepkit",
  "src/app/[locale]/(prepkit)",
  "src/app/[locale]/(marketing)",
  "src/lib/prepkit",
  "src/styles/globals.css",
];
// next/og renders an image, not a document; it has no writing direction.
const SKIP = [/\.test\.tsx?$/, /\/og\/route\.tsx$/, /opengraph-image/];

function files(path) {
  if (statSync(path).isFile()) return [path];
  return readdirSync(path).flatMap((name) => files(join(path, name)));
}

const problems = [];
for (const root of ROOTS)
  for (const file of files(root)) {
    if (!/\.(tsx?|css)$/.test(file) || SKIP.some((re) => re.test(file)))
      continue;
    for (const { line, token } of physicalUtilities(readFileSync(file, "utf8")))
      problems.push(`${file}:${line} ${token}`);
  }

if (problems.length) {
  console.error(
    `Physical direction utilities in PrepKit code (use ms/me, ps/pe, start/end, text-start/end, border-s/e, rounded-s/e):\n${problems.join("\n")}`,
  );
  process.exit(1);
}
console.log(
  "Logical properties: no physical left/right utilities in PrepKit paths.",
);
