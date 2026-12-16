import { readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { describe, expect, it } from "vitest";

const MIGRATION = path.resolve(
  process.cwd(),
  "drizzle/0007_concerned_colonel_america.sql",
);

describe("country persistence migration", () => {
  it("is one additive, non-destructive locale backfill", () => {
    const sql = readFileSync(MIGRATION, "utf8").trim();
    expect(sql).toBe(
      `ALTER TABLE "documents" ADD COLUMN "locale" text DEFAULT 'en' NOT NULL;`,
    );
    expect(sql).not.toMatch(/\b(?:DROP|DELETE|TRUNCATE|UPDATE)\b/i);
    expect(sql).not.toMatch(/orders|currency|country/i);
  });

  const TEST_DB = process.env.TEST_DATABASE_URL;
  const itIfDb = TEST_DB ? it : it.skip;

  itIfDb("applies to an existing document row and backfills en", async () => {
    const client = postgres(TEST_DB as string, { max: 1, prepare: false });
    const schema = `migration_${crypto.randomUUID().replaceAll("-", "")}`;
    try {
      await client.begin(async (sql) => {
        await sql.unsafe(`CREATE SCHEMA "${schema}"`);
        await sql.unsafe(`SET LOCAL search_path TO "${schema}"`);
        await sql.unsafe('CREATE TABLE "documents" ("id" text PRIMARY KEY)');
        await sql.unsafe("INSERT INTO documents (id) VALUES ('legacy')");
        await sql.unsafe(readFileSync(MIGRATION, "utf8"));
        const rows = await sql<{ id: string; locale: string }[]>`
          SELECT id, locale FROM documents
        `;
        expect(rows).toEqual([{ id: "legacy", locale: "en" }]);
        await sql.unsafe("INSERT INTO documents (id) VALUES ('new')");
        const defaults = await sql<{ locale: string }[]>`
          SELECT locale FROM documents WHERE id = 'new'
        `;
        expect(defaults[0]?.locale).toBe("en");
        await sql.unsafe(`DROP SCHEMA "${schema}" CASCADE`);
      });
    } finally {
      await client.end({ timeout: 5 });
    }
  });
});
