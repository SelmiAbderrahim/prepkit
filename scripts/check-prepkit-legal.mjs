/**
 * Deterministic prompt-43 catalog/registry gate; no test fixtures or provider calls.
 *
 * Prompt 62 P0-2 adds the operator-facts check:
 *
 *   node scripts/check-prepkit-legal.mjs                       # warns
 *   node scripts/check-prepkit-legal.mjs --deploy-env .env     # fails
 *
 * Without `--deploy-env` (the `pnpm build` path) missing operator facts are
 * printed as a warning. With it (the `make deploy` preflight) every fact in
 * `src/lib/prepkit/operator-fields.ts` must be set in that env file, or the
 * script exits 1 and lists the missing variable names. Values are never
 * printed. It also refuses catalog copy or renderer code that would put an
 * unfinished-placeholder banner on a public legal page.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import ts from "typescript";
import { draftingProblems } from "./lib/legal-drafting.mjs";

async function importTs(file) {
  const js = ts.transpileModule(await readFile(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  return import(
    `data:text/javascript;base64,${Buffer.from(js).toString("base64")}`
  );
}

/** KEY=value lines, optional quotes; values never leave this function. */
function parseEnvFile(text) {
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(
      raw,
    );
    if (!match || raw.trim().startsWith("#")) continue;
    let value = match[2].trim();
    if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, "");
    out[match[1]] = value;
  }
  return out;
}

const deployIndex = process.argv.indexOf("--deploy-env");
const deployEnvFile = deployIndex > -1 ? process.argv[deployIndex + 1] : null;
if (deployIndex > -1 && !deployEnvFile) {
  // Prompt 70 P0-1: a deploy preflight without its env file must fail, not
  // fall back to the build path's warning.
  console.error("✖ --deploy-env needs an env file path.");
  process.exit(1);
}
const { missingOperatorEnv } = await importTs(
  "src/lib/prepkit/operator-fields.ts",
);
const operatorSource = deployEnvFile
  ? parseEnvFile(readFileSync(deployEnvFile, "utf8"))
  : process.env;
const missingOperator = missingOperatorEnv(operatorSource);
if (missingOperator.length > 0) {
  const lines = missingOperator.map((key) => `  - ${key}`).join("\n");
  if (deployEnvFile) {
    console.error(
      `✖ Production deploy blocked: missing operator legal facts in ${deployEnvFile}:\n${lines}\nSupply verified operator values (see .env.example); never invent them.`,
    );
    process.exit(1);
  }
  console.warn(
    `⚠ Operator legal facts not set (public legal pages omit them; a production deploy refuses to start):\n${lines}`,
  );
}

/** Copy that would publish an unfinished-placeholder banner (P0-2). */
const PUBLIC_PLACEHOLDER =
  /Human review required|Not confirmed by the operator|awaiting confirmation|by the operator are not yet confirmed/i;

const { legalSlugs, LEGAL_EFFECTIVE_DATE, LEGAL_VERSION, SECURITY_EXPIRES } =
  await importTs("src/lib/prepkit/legal.ts");
const locales = ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"];
const registry = JSON.parse(
  await readFile("src/lib/prepkit/fixtures/licensing.json", "utf8"),
);
function topology(value, prefix = "") {
  return Object.entries(value)
    .flatMap(([key, item]) =>
      typeof item === "string"
        ? [`${prefix}${key}`]
        : topology(item, `${prefix}${key}.`),
    )
    .sort();
}
let expected;
const englishLegal = JSON.parse(await readFile("messages/en.json", "utf8"))
  .prepkit.legal;
for (const locale of locales) {
  const catalog = JSON.parse(await readFile(`messages/${locale}.json`, "utf8"))
    .prepkit.legal;
  const drafting = draftingProblems(locale, catalog, englishLegal);
  assert(
    drafting.length === 0,
    `${locale}: internal drafting notes on public legal pages:\n  ${drafting.join("\n  ")}`,
  );
  assert.deepEqual(
    Object.keys(catalog.pages).sort(),
    [...legalSlugs].sort(),
    `${locale}: inventory`,
  );
  for (const key of topology(catalog)) {
    const value = key.split(".").reduce((node, part) => node?.[part], catalog);
    assert(
      typeof value !== "string" || !PUBLIC_PLACEHOLDER.test(value),
      `${locale}: prepkit.legal.${key} publishes an unfinished placeholder`,
    );
  }
  const keys = topology(catalog);
  if (expected) assert.deepEqual(keys, expected, `${locale}: topology`);
  expected = keys;
  for (const [slug, page] of Object.entries(catalog.pages)) {
    assert(
      page.title.trim() && page.description.trim() && page.sections.length,
      `${locale}/${slug}: empty`,
    );
    for (const section of page.sections) {
      assert(section.heading.trim() && section.body.trim());
      assert(
        !/\[TODO\]|YYYY-MM-DD|\b(?:guaranteed|official|escrow)\b|we store your key/i.test(
          section.body,
        ),
        `${locale}/${slug}: forbidden claim or placeholder`,
      );
    }
  }
}
assert.match(LEGAL_EFFECTIVE_DATE, /^\d{4}-\d{2}-\d{2}$/);
assert(LEGAL_VERSION.startsWith(LEGAL_EFFECTIVE_DATE));
assert(Date.parse(SECURITY_EXPIRES) > Date.now(), "security.txt expired");
assert(
  Date.parse(SECURITY_EXPIRES) - Date.parse(LEGAL_EFFECTIVE_DATE) <
    366 * 86400000,
);
const licenseIds = new Set(registry.licenses.map((item) => item.id));
for (const source of registry.sourceRepositories)
  assert(licenseIds.has(source.licenseId), source.id);
const renderer = await readFile(
  "src/components/prepkit/legal/page.tsx",
  "utf8",
);
assert(
  renderer.includes("SOURCE_REPOSITORY_REGISTRY.map("),
  "Attribution must enumerate the registry",
);
assert(
  renderer.includes("operatorConfig()") &&
    !/ui\.(?:review|unconfirmed)|needsReview/.test(renderer),
  "Legal pages must read operatorConfig() and never render a review banner",
);
for (const id of [
  "system-design-primer",
  "free-programming-books",
  "tech-interview-handbook",
  "javascript-algorithms",
  "coding-interview-university",
])
  assert(registry.sourceRepositories.some((source) => source.id === id));
console.log(
  JSON.stringify({
    localeCount: locales.length,
    policiesPerLocale: legalSlugs.length,
    legalKeys: expected.length,
    sourceCount: registry.sourceRepositories.length,
    effectiveDate: LEGAL_EFFECTIVE_DATE,
    missingOperatorFacts: missingOperator.length,
    securityExpires: SECURITY_EXPIRES,
    status: "pass",
  }),
);
