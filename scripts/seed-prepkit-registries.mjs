import { readFile } from "node:fs/promises";
import postgres from "postgres";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl)
  throw new Error("DATABASE_URL is required to seed registries");

const loadFixture = async (name) =>
  JSON.parse(
    await readFile(
      new URL(`../src/lib/prepkit/fixtures/${name}.json`, import.meta.url),
      "utf8",
    ),
  );

const taxonomy = await loadFixture("taxonomy");
const licensing = await loadFixture("licensing");
const client = postgres(databaseUrl, { max: 1 });
/** Must match `ORIGINAL_QUESTION_PATTERNS` in `src/lib/prepkit/original-questions.ts`. */
const BASE_QUESTION_PATTERNS = [
  "arrays",
  "binary-search",
  "dynamic-programming",
  "graphs",
  "sliding-window",
  "system-design",
  "trees",
  "two-pointers",
];

const namedRows = (group, ids) =>
  ids.map((id, sortOrder) => ({
    id,
    slug: id,
    name_key: `prepkit.registries.${group}.${id}`,
    sort_order: (sortOrder + 1) * 10,
  }));

const assertLicenseRules = () => {
  const licenseById = new Map(
    licensing.licenses.map((license) => [license.id, license]),
  );
  for (const source of licensing.sourceRepositories) {
    const license = licenseById.get(source.licenseId);
    if (!license)
      throw new Error(`Unknown license ${source.licenseId} for ${source.id}`);
    if (
      ["LINK_ONLY", "UNVERIFIED_BLOCKED"].includes(source.classification) &&
      license.embeddable
    ) {
      throw new Error(
        `${source.id} cannot pair ${source.classification} with an embeddable license`,
      );
    }
    if (license.shareAlike && source.classification !== "SHARE_ALIKE_SECTION") {
      throw new Error(
        `${source.id} must use SHARE_ALIKE_SECTION for a share-alike license`,
      );
    }
  }
};

const upsertNamed = async (sql, table, rows) => {
  await sql`
    insert into ${sql(table)} ${sql(rows, "id", "slug", "name_key", "sort_order")}
    on conflict (id) do update set
      name_key = excluded.name_key,
      sort_order = excluded.sort_order,
      updated_at = now()
    where (${sql(table)}.name_key, ${sql(table)}.sort_order)
      is distinct from (excluded.name_key, excluded.sort_order)
  `;
};

try {
  assertLicenseRules();
  await client.begin(async (sql) => {
    await sql`
      insert into prepkit_licenses ${sql(
        licensing.licenses.map((row) => ({
          id: row.id,
          spdx_id: row.spdxId,
          display_name: row.displayName,
          license_url: row.licenseUrl,
          attribution_template: row.attributionTemplate,
          share_alike: row.shareAlike,
          embeddable: row.embeddable,
          notice_text: row.noticeText,
        })),
      )}
      on conflict (id) do update set
        display_name = excluded.display_name,
        license_url = excluded.license_url,
        attribution_template = excluded.attribution_template,
        share_alike = excluded.share_alike,
        embeddable = excluded.embeddable,
        notice_text = excluded.notice_text,
        updated_at = now()
      where (prepkit_licenses.display_name, prepkit_licenses.license_url,
             prepkit_licenses.attribution_template, prepkit_licenses.share_alike,
             prepkit_licenses.embeddable, prepkit_licenses.notice_text)
        is distinct from (excluded.display_name, excluded.license_url,
             excluded.attribution_template, excluded.share_alike,
             excluded.embeddable, excluded.notice_text)
    `;

    const categoryRows = taxonomy.categories.map((row) => ({
      id: row.id,
      slug: row.slug,
      name_key: row.nameKey,
      description_key: row.descriptionKey,
      parent_id: null,
      sort_order: row.sortOrder,
    }));
    await sql`
      insert into prepkit_categories ${sql(categoryRows)}
      on conflict (id) do update set
        name_key = excluded.name_key,
        description_key = excluded.description_key,
        sort_order = excluded.sort_order,
        updated_at = now()
      where (prepkit_categories.name_key, prepkit_categories.description_key,
             prepkit_categories.sort_order)
        is distinct from (excluded.name_key, excluded.description_key,
             excluded.sort_order)
    `;
    for (const category of taxonomy.categories.filter((row) => row.parentId)) {
      await sql`update prepkit_categories set parent_id = ${category.parentId}
        where id = ${category.id} and parent_id is distinct from ${category.parentId}`;
    }

    await upsertNamed(
      sql,
      "prepkit_topics",
      namedRows("topics", taxonomy.topics),
    );
    // Content-depth program (2026-12-09): PrepKit original questions may name
    // any base pattern, so they exist after this seed alone. Same id, name
    // key and order as `seed-prepkit-company-policies.mjs`, which still owns
    // them; an existing row is left untouched here.
    for (const [index, pattern] of BASE_QUESTION_PATTERNS.entries()) {
      await sql`insert into prepkit_question_patterns (id, slug, name_key, sort_order, published_at)
        values (${pattern}, ${pattern}, ${`prepkit.questionPatterns.${pattern}`}, ${(index + 1) * 10}, now())
        on conflict (id) do nothing`;
    }
    for (const [
      index,
      pattern,
    ] of taxonomy.additionalQuestionPatterns.entries()) {
      await sql`insert into prepkit_question_patterns (id, slug, name_key, sort_order, published_at)
        values (${pattern}, ${pattern}, ${`prepkit.registries.topics.${pattern}`}, ${(index + 1) * 10}, now())
        on conflict (id) do update set name_key = excluded.name_key, sort_order = excluded.sort_order, updated_at = now()
        where (prepkit_question_patterns.name_key, prepkit_question_patterns.sort_order)
          is distinct from (excluded.name_key, excluded.sort_order)`;
    }
    await upsertNamed(sql, "prepkit_roles", namedRows("roles", taxonomy.roles));
    await upsertNamed(
      sql,
      "prepkit_languages",
      namedRows("languages", taxonomy.languages),
    );
    await upsertNamed(
      sql,
      "prepkit_difficulty_levels",
      namedRows("difficultyLevels", taxonomy.difficultyLevels),
    );
    await upsertNamed(
      sql,
      "prepkit_listing_types",
      namedRows("listingTypes", taxonomy.listingTypes),
    );

    await sql`
      insert into prepkit_source_repositories ${sql(
        licensing.sourceRepositories.map((row) => ({
          id: row.id,
          repository_url: row.repositoryUrl,
          owner_name: row.ownerName,
          default_branch: row.defaultBranch,
          license_id: row.licenseId,
          classification: row.classification,
          sync_cadence: row.syncCadence,
          last_verified_license_commit: row.lastVerifiedLicenseCommit,
          notes: row.notes,
        })),
      )}
      on conflict (id) do update set
        repository_url = excluded.repository_url,
        owner_name = excluded.owner_name,
        default_branch = excluded.default_branch,
        license_id = excluded.license_id,
        classification = excluded.classification,
        sync_cadence = excluded.sync_cadence,
        last_verified_license_commit = excluded.last_verified_license_commit,
        notes = excluded.notes,
        updated_at = now()
      where (prepkit_source_repositories.repository_url,
             prepkit_source_repositories.owner_name,
             prepkit_source_repositories.default_branch,
             prepkit_source_repositories.license_id,
             prepkit_source_repositories.classification,
             prepkit_source_repositories.sync_cadence,
             prepkit_source_repositories.last_verified_license_commit,
             prepkit_source_repositories.notes)
        is distinct from (excluded.repository_url, excluded.owner_name,
             excluded.default_branch, excluded.license_id,
             excluded.classification, excluded.sync_cadence,
             excluded.last_verified_license_commit, excluded.notes)
    `;

    await sql`
      insert into prepkit_registry_seed_versions (seed_name, version)
      values ('prepkit-registries', ${`${taxonomy.version}+${licensing.version}`})
      on conflict (seed_name) do update set version = excluded.version, applied_at = now()
      where prepkit_registry_seed_versions.version is distinct from excluded.version
    `;
  });
  console.log(
    `PrepKit registries seeded at ${taxonomy.version}+${licensing.version}; existing rows were preserved and unchanged rows were not rewritten.`,
  );
} finally {
  await client.end();
}
