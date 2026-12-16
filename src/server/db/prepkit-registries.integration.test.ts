// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { REGISTRY_SEED_VERSION } from "@/lib/prepkit/registries";
import { applyTestSchema } from "@/test/db-schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
let sql: ReturnType<typeof postgres>;

function seed(): string {
  return execFileSync(
    process.execPath,
    ["scripts/seed-prepkit-registries.mjs"],
    {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: databaseUrl },
      encoding: "utf8",
    },
  ).trim();
}

describe("PrepKit registry database contract", () => {
  beforeAll(async () => {
    if (!databaseUrl) {
      throw new Error(
        "TEST_DATABASE_URL is required for PrepKit registry integration tests",
      );
    }
    sql = postgres(databaseUrl, { max: 1, prepare: false });
    await applyTestSchema(sql);
    seed();
  }, 30_000);

  afterAll(async () => {
    await sql?.end({ timeout: 5 });
  });

  it("replays every migration, including the registry migration", () => {
    const migrations = readdirSync(path.resolve(process.cwd(), "drizzle"))
      .filter((file) => file.endsWith(".sql"))
      .sort();
    expect(migrations[0]).toMatch(/^0000_/);
    expect(migrations).toContain("0008_chilly_spirit.sql");
  });

  it("enforces unique slugs in every taxonomy registry", async () => {
    const cases = [
      ["prepkit_categories", "data-structures", "algorithms"],
      ["prepkit_topics", "strings", "arrays"],
      ["prepkit_roles", "frontend-engineer", "software-engineer"],
      ["prepkit_languages", "typescript", "javascript"],
      ["prepkit_difficulty_levels", "medium", "easy"],
      ["prepkit_listing_types", "course", "resource"],
    ] as const;

    for (const [table, targetId, duplicateSlug] of cases) {
      await expect(
        sql.unsafe(
          `update ${table} set slug = '${duplicateSlug}' where id = '${targetId}'`,
        ),
      ).rejects.toThrow(/unique/i);
    }
  });

  it("requires valid category parents and refuses to delete referenced parents", async () => {
    await expect(
      sql`insert into prepkit_categories (id, slug, name_key, description_key) values ('test-orphan', 'test-orphan', 'test.orphan', 'test.orphan.description') returning id`,
    ).resolves.toHaveLength(1);
    await expect(
      sql`update prepkit_categories set parent_id = 'missing-parent' where id = 'test-orphan'`,
    ).rejects.toThrow(/foreign key/i);
    await expect(
      sql`delete from prepkit_categories where id = 'algorithms'`,
    ).rejects.toThrow(/foreign key/i);
    await sql`delete from prepkit_categories where id = 'test-orphan'`;
  });

  it("rejects blocked, link-only, and share-alike license mismatches", async () => {
    const insert = (id: string, licenseId: string, classification: string) =>
      sql`
        insert into prepkit_source_repositories
          (id, repository_url, owner_name, default_branch, license_id,
           classification, sync_cadence, last_verified_license_commit, notes)
        values
          (${id}, ${`https://example.invalid/${id}`}, ${`fixture/${id}`}, 'main',
           ${licenseId}, ${classification}, 'manual-only', 'fixture-commit', 'fixture')
        returning id
      `;

    await expect(insert("test-link-mit", "mit", "LINK_ONLY")).rejects.toThrow(
      /blocked source classifications/i,
    );
    await expect(
      insert("test-blocked-mit", "mit", "UNVERIFIED_BLOCKED"),
    ).rejects.toThrow(/blocked source classifications/i);
    await expect(
      insert("test-share-mit", "mit", "SHARE_ALIKE_SECTION"),
    ).rejects.toThrow(/requires a share-alike license/i);
    await expect(
      insert("test-share-general", "cc-by-sa-4.0", "EMBED_WITH_ATTRIBUTION"),
    ).rejects.toThrow(/share-alike licenses require/i);
    await expect(
      insert("test-valid-link", "non-redistributable", "LINK_ONLY"),
    ).resolves.toHaveLength(1);
    await expect(
      sql`update prepkit_licenses set embeddable = true where id = 'non-redistributable'`,
    ).rejects.toThrow(/license update conflicts/i);
    await sql`delete from prepkit_source_repositories where id = 'test-valid-link'`;
  });

  it("refuses to delete licenses referenced by a source", async () => {
    await expect(
      sql`delete from prepkit_licenses where id = 'mit'`,
    ).rejects.toThrow(/foreign key/i);
  });

  it("keeps published slugs immutable until a redirect exists", async () => {
    await sql`update prepkit_topics set published_at = '2026-09-25T12:00:00Z' where id = 'arrays'`;
    await expect(
      sql`update prepkit_topics set slug = 'array-questions' where id = 'arrays'`,
    ).rejects.toThrow(/published slugs require a redirect/i);

    await sql`
      insert into prepkit_slug_redirects
        (registry_type, entity_id, from_slug, to_slug)
      values ('prepkit_topics', 'arrays', 'arrays', 'array-questions')
    `;
    await expect(
      sql`update prepkit_topics set slug = 'array-questions' where id = 'arrays' returning slug`,
    ).resolves.toEqual([{ slug: "array-questions" }]);
  });

  it("seeds idempotently, records its version, and preserves unlisted rows", async () => {
    await sql`
      insert into prepkit_topics (id, slug, name_key, sort_order)
      values ('test-preserved-topic', 'test-preserved-topic', 'test.preserved', 999)
    `;
    const firstOutput = seed();
    const afterFirst = await sql`
      select id, slug, name_key, sort_order from prepkit_topics order by id
    `;
    const secondOutput = seed();
    const afterSecond = await sql`
      select id, slug, name_key, sort_order from prepkit_topics order by id
    `;
    const version = await sql`
      select seed_name, version from prepkit_registry_seed_versions
      where seed_name = 'prepkit-registries'
    `;

    expect(firstOutput).toBe(secondOutput);
    expect(afterSecond).toEqual(afterFirst);
    expect(afterSecond.some(({ id }) => id === "test-preserved-topic")).toBe(
      true,
    );
    expect(version).toEqual([
      { seed_name: "prepkit-registries", version: REGISTRY_SEED_VERSION },
    ]);
  });
});
