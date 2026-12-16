// `pnpm db:bootstrap`: migrations and the starter catalog for a new install.
//
// Every step is the normal, audited command, so running this twice changes
// nothing. Tracked files are never written. The steps that need an editor use
// PREPKIT_SEED_ACTOR_ID when it is set. Otherwise they use a local seed account
// that nobody can sign in to and that loses the admin role when the run ends.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import postgres from "postgres";

const SEED_ACCOUNT = {
  id: "00000000-0000-4000-8000-00005eed0001",
  email: "seed@prepkit.invalid",
};

if (!process.env.DATABASE_URL && existsSync(".env")) {
  process.loadEnvFile(".env");
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set. Copy .env.example to .env first.");
  process.exit(1);
}

// The catalog import accepts link checks of the last 30 days. The evidence in
// this repository is judged on the day it was recorded.
const reviewedAt = JSON.parse(
  readFileSync("data/prepkit-seed/repository-catalog.json", "utf8"),
)
  .entries.map((entry) => entry.link?.checkedAt ?? "")
  .sort()
  .at(-1);

const actorId = process.env.PREPKIT_SEED_ACTOR_ID || SEED_ACCOUNT.id;
const scratch = mkdtempSync(path.join(tmpdir(), "prepkit-bootstrap-"));
const env = {
  ...process.env,
  PREPKIT_SEED_ACTOR_ID: actorId,
  SKIP_ENV_VALIDATION: "true",
};

function run(label, args) {
  console.log(`→ ${label}`);
  const result = spawnSync(process.execPath, args, {
    env,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) {
    console.error(`${result.stdout ?? ""}${result.stderr ?? ""}`.trim());
    throw new Error(`"${label}" failed.`);
  }
}
const seed = (label, ...args) =>
  run(label, [
    "scripts/run-prepkit-ingestion.mjs",
    "scripts/prepkit-seed/cli.ts",
    ...args,
  ]);

async function withDatabase(callback) {
  const sql = postgres(process.env.DATABASE_URL, {
    max: 1,
    onnotice: () => {},
  });
  try {
    return await callback(sql);
  } finally {
    await sql.end();
  }
}
const ownsActor = actorId === SEED_ACCOUNT.id;

try {
  run("Migrations", ["scripts/migrate.mjs"]);
  run("Taxonomy and licence registries", [
    "scripts/seed-prepkit-registries.mjs",
  ]);
  run("Companies and AI policies", [
    "scripts/seed-prepkit-company-policies.mjs",
  ]);
  if (ownsActor) {
    await withDatabase(async (sql) => {
      await sql`insert into users (id, email, name)
        values (${SEED_ACCOUNT.id}, ${SEED_ACCOUNT.email}, 'PrepKit seed')
        on conflict (id) do nothing`;
      await sql`insert into prepkit_member_roles (user_id, role)
        values (${SEED_ACCOUNT.id}, 'admin')
        on conflict (user_id) do update set role = 'admin'`;
    });
  }
  seed(
    "Resource catalog",
    "catalog-import",
    `--now=${reviewedAt}`,
    `--output=${path.join(scratch, "approved.json")}`,
  );
  seed("Link-only reading list", "link-only-listings");
  seed("Reference questions", "question-approve-slugs");
  seed("Practice questions", "original-questions-import");
  seed("Roadmaps", "roadmap-seed");
  seed("Roadmap practice", "roadmap-practice");
  seed("Starter tracks", "roadmap-starter");
  seed("Interview scenarios", "scenarios-import");
  seed("Guide pages", "directory-pages-import");
  console.log("Done. Start the application with `pnpm dev`.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  if (ownsActor) {
    await withDatabase(
      (sql) =>
        sql`delete from prepkit_member_roles where user_id = ${SEED_ACCOUNT.id}`,
    ).catch(() => {});
  }
  rmSync(scratch, { recursive: true, force: true });
}
