import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import type postgres from "postgres";

function migrationsDir(): string {
  return path.resolve(__dirname, "../../drizzle");
}

function migrationFiles(): string[] {
  const directory = migrationsDir();
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((file) => file.endsWith(".sql"))
    .sort();
}

export function hasMigrations(): boolean {
  return migrationFiles().length > 0;
}

async function schemaIsApplied(
  client: ReturnType<typeof postgres>,
  schema: string,
): Promise<boolean> {
  const rows = await client.unsafe<{ exists: boolean }[]>(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.tables
       WHERE table_schema = '${schema}' AND table_name = 'users'
     ) AS exists`,
  );
  return rows[0]?.exists === true;
}

/**
 * Replay a complete committed migration chain, or require a schema applied by
 * `pnpm db:push --force` when the repository contains no replayable baseline.
 */
export async function applyTestSchema(
  client: ReturnType<typeof postgres>,
  schema = "public",
): Promise<void> {
  const files = migrationFiles();
  const hasBaseline = files.some((file) => file.startsWith("0000_"));

  if (files.length === 0 || !hasBaseline) {
    if (await schemaIsApplied(client, schema)) return;
    throw new Error(
      `No drizzle/*.sql migrations and no '${schema}' schema in the test database. Run \`pnpm db:push --force\` against TEST_DATABASE_URL first (or \`pnpm db:generate\` to emit migrations).`,
    );
  }

  await client.unsafe(`DROP SCHEMA IF EXISTS ${schema} CASCADE;`);
  await client.unsafe(`CREATE SCHEMA ${schema};`);
  if (schema !== "public") {
    await client.unsafe(`SET search_path TO ${schema};`);
  }

  const directory = migrationsDir();
  for (const file of files) {
    const sqlText = readFileSync(path.join(directory, file), "utf8");
    for (const statement of sqlText.split("--> statement-breakpoint")) {
      const trimmed = statement.trim();
      if (trimmed) await client.unsafe(trimmed);
    }
  }
}
