import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

import { eq, sql } from "drizzle-orm";

import { type Scenario, scenarioFile } from "../../src/lib/prepkit/scenarios";
import { scenarios } from "../../src/server/db/schema";

/**
 * AI-allowed round scenarios (prompt 67 R.1): validate and import the
 * reviewed JSON files. Status comes from the file, so a scenario lands as a
 * draft and goes public only when an operator sets it to `approved` after
 * review. Upsert by slug; an unchanged file changes nothing.
 */
export const SCENARIOS_DIR = "data/prepkit-seed/scenarios";

export type ScenarioProblem = { file: string; message: string };

const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value as object)
        .sort()
        .map((key) => [
          key,
          canonical((value as Record<string, unknown>)[key]),
        ]),
    );
  return value;
};
export function scenarioHash(value: Scenario) {
  return createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");
}

export async function readScenarios(dir = SCENARIOS_DIR) {
  const problems: ScenarioProblem[] = [];
  const items: Scenario[] = [];
  let names: string[] = [];
  try {
    names = (await readdir(dir))
      .filter((name) => name.endsWith(".json"))
      .sort();
  } catch {
    return { scenarios: items, problems, files: 0 };
  }
  const slugs = new Set<string>();
  for (const name of names) {
    const file = path.join(dir, name);
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(file, "utf8"));
    } catch (error) {
      problems.push({
        file,
        message: `invalid JSON: ${(error as Error).message}`,
      });
      continue;
    }
    const parsed = scenarioFile.safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues.slice(0, 20))
        problems.push({
          file,
          message: `${issue.path.join(".")}: ${issue.message}`,
        });
      continue;
    }
    const value = parsed.data.scenario;
    if (`${value.slug}.json` !== name)
      problems.push({ file, message: "file name must be <slug>.json" });
    if (slugs.has(value.slug))
      problems.push({ file, message: `duplicate slug ${value.slug}` });
    slugs.add(value.slug);
    items.push(value);
  }
  return { scenarios: items, problems, files: names.length };
}

export function scenarioSummary(items: Scenario[]) {
  const count = (key: (item: Scenario) => string) =>
    items.reduce<Record<string, number>>((out, item) => {
      out[key(item)] = (out[key(item)] ?? 0) + 1;
      return out;
    }, {});
  return {
    total: items.length,
    byMode: count((item) => item.mode),
    byLanguage: count((item) => item.language),
    byDifficulty: count((item) => item.difficulty),
    byStatus: count((item) => item.status),
    starters: items.filter((item) => item.starter).map((item) => item.slug),
    defectTypes: [
      ...new Set(items.flatMap((item) => item.defects.map((d) => d.type))),
    ].sort(),
  };
}

type DB = any;

export async function importScenarios(
  db: DB,
  options: { dryRun: boolean; dir?: string; now?: Date },
) {
  const { scenarios: items, problems } = await readScenarios(options.dir);
  if (problems.length)
    throw new Error(
      `scenarios-invalid\n${problems.map((p) => `${p.file}: ${p.message}`).join("\n")}`,
    );
  const now = options.now ?? new Date();
  const report = {
    dryRun: options.dryRun,
    created: 0,
    revised: 0,
    unchanged: 0,
    scenarios: [] as Array<{ slug: string; action: string; status: string }>,
  };
  const run = async (tx: DB) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('prepkit-scenarios-import'))`,
    );
    for (const item of items) {
      const hash = scenarioHash(item);
      const [existing] = await tx
        .select({ id: scenarios.id, contentHash: scenarios.contentHash })
        .from(scenarios)
        .where(eq(scenarios.slug, item.slug))
        .for("update");
      const action = !existing
        ? "create"
        : existing.contentHash === hash
          ? "unchanged"
          : "revise";
      report.scenarios.push({ slug: item.slug, action, status: item.status });
      if (action === "unchanged") {
        report.unchanged++;
        continue;
      }
      if (action === "create") report.created++;
      else report.revised++;
      if (options.dryRun) continue;
      const values = {
        slug: item.slug,
        mode: item.mode,
        language: item.language,
        difficulty: item.difficulty,
        starter: item.starter,
        copies: item.copies,
        code: item.code,
        answerKey: {
          defects: item.defects,
          verificationPlan: item.verificationPlan,
        },
        script: item.script ?? null,
        status: item.status,
        verification: item.verification,
        license: item.license,
        contentHash: hash,
        reviewedAt: new Date(item.reviewedAt),
        updatedAt: now,
      };
      if (existing)
        await tx
          .update(scenarios)
          .set(values)
          .where(eq(scenarios.id, existing.id));
      else await tx.insert(scenarios).values(values);
    }
  };
  await db.transaction(run);
  return report;
}
