// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { CompanyData, QuestionData } from "@/lib/prepkit/companies";
import * as schema from "@/server/db/schema";
import {
  EditorialError,
  companiesByPolicy,
  companyBySlug,
  questionBySlug,
  questionIndex,
  writeEditorial,
} from "@/server/prepkit/company-questions";
import { applyTestSchema } from "@/test/db-schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const ADMIN_ID = "16000000-0000-4000-8000-000000000001";
const MEMBER_ID = "16000000-0000-4000-8000-000000000002";
const SECOND_ADMIN_ID = "16000000-0000-4000-8000-000000000003";
const commit = "c".repeat(40);

let sql: ReturnType<typeof postgres>;
let database: ReturnType<typeof drizzle<typeof schema>>;

function required<T>(value: T | undefined): T {
  if (value === undefined)
    throw new Error("Required synthetic fixture missing");
  return value;
}

function company(
  slug: string,
  allowsAI: CompanyData["allowsAI"] = "unknown",
): CompanyData {
  return {
    slug,
    name: `Synthetic ${slug}`,
    logo: null,
    interviewProcess: [
      {
        name: "Screen",
        format: "Video",
        durationMinutes: 45,
        allowsAI,
        notes: "Confirm tools with the recruiter.",
      },
      {
        name: "Onsite",
        format: "Pairing",
        durationMinutes: 60,
        allowsAI: "no",
        notes: "No tools.",
      },
    ],
    allowsAI,
    aiPolicyNotes: `Synthetic ${allowsAI} policy evidence.`,
    sourceUrl: `https://example.invalid/policy/${slug}`,
    sourcePublishedAt: "2026-09-20",
    verifiedAt: "2026-09-21",
    verifiedBy: ADMIN_ID,
    verificationStatus: allowsAI === "yes" ? "verified" : "secondhand",
    policyStaleDays: 90,
    salaries: [
      {
        role: "Engineer",
        region: "Remote",
        currency: "USD",
        minMinor: 100_00,
        maxMinor: 200_00,
        sourceUrl: `https://example.invalid/salary/${slug}`,
        sourcePublishedAt: "2026-09-19",
      },
    ],
    status: "approved",
  };
}

function question(slug: string): QuestionData {
  return {
    slug,
    title: `Synthetic ${slug} arrays challenge`,
    body: "Original synthetic question body.",
    topicId: "arrays",
    patternId: "two-pointers",
    difficulty: "easy",
    externalUrl: `https://example.invalid/problems/${slug}`,
    source: "Synthetic fixture",
    license: "mit",
    sourceRepo: "tech-interview-handbook",
    sourceCommit: commit,
    lastSynced: "2026-09-25T12:00:00.000Z",
    attribution: {
      sourceUrl: `https://example.invalid/source/${slug}`,
      party: "Synthetic Publisher",
      notice: "Synthetic test notice.",
      licenseSnapshotHash: null,
      acquisitionMethod: "manual",
      contentHash: null,
      modificationNote: "Created for deterministic testing.",
      section: "directory",
    },
    listMemberships: ["blind_75", "grind_75"],
    status: "approved",
  };
}

beforeAll(async () => {
  if (!databaseUrl) {
    throw new Error(
      "TEST_DATABASE_URL is required for PrepKit company/question integration tests",
    );
  }
  sql = postgres(databaseUrl, { max: 12, prepare: false });
  await applyTestSchema(sql);
  execFileSync(process.execPath, ["scripts/seed-prepkit-registries.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
  database = drizzle(sql, { schema });
  await sql`
    insert into prepkit_question_patterns (id, slug, name_key, sort_order, published_at)
    values ('two-pointers', 'two-pointers', 'prepkit.questionPatterns.two-pointers', 10, now())
    on conflict (id) do nothing
  `;
  await sql`
    insert into users (id, email, email_verified, role) values
      (${ADMIN_ID}, 'company-admin@example.invalid', true, 'user'),
      (${MEMBER_ID}, 'company-member@example.invalid', true, 'user'),
      (${SECOND_ADMIN_ID}, 'company-admin-two@example.invalid', true, 'user')
  `;
  await sql`
    insert into prepkit_member_roles (user_id, role) values
      (${ADMIN_ID}, 'admin'), (${SECOND_ADMIN_ID}, 'admin')
  `;
}, 30_000);

afterAll(async () => {
  await sql?.end({ timeout: 5 });
});

describe.sequential("PrepKit company/question database contract", () => {
  it("replays migration tables, constraints, generated search columns, and indexes", async () => {
    const migration = readFileSync(
      "drizzle/0011_prepkit_company_questions.sql",
      "utf8",
    );
    expect(migration).toContain("prepkit_companies_search_idx");
    expect(migration).toContain("prepkit_questions_title_trgm_idx");
    const indexes = await sql<{ tablename: string; indexname: string }[]>`
      select tablename, indexname from pg_indexes
      where tablename in ('prepkit_companies','prepkit_questions')
      order by indexname
    `;
    expect(indexes.map((row) => row.indexname)).toEqual(
      expect.arrayContaining([
        "prepkit_companies_allows_ai_idx",
        "prepkit_companies_search_idx",
        "prepkit_companies_name_trgm_idx",
        "prepkit_questions_topic_pattern_idx",
        "prepkit_questions_search_idx",
        "prepkit_questions_title_trgm_idx",
      ]),
    );
  });

  it("filters every allowsAI value and searches weighted/trigram text", async () => {
    for (const allowsAI of ["yes", "some_rounds", "no", "unknown"] as const) {
      const slug = `policy-${allowsAI.replace("_", "-")}`;
      await writeEditorial(database, {
        aggregate: "company",
        action: "create",
        actorId: ADMIN_ID,
        idempotencyKey: `create-company-${allowsAI}`,
        reason: "Create policy fixture",
        data: company(slug, allowsAI),
      });
      const rows = await companiesByPolicy(database, allowsAI, "", 20);
      expect(rows.map((row) => row.slug)).toContain(slug);
      expect(rows.every((row) => row.allowsAI === allowsAI)).toBe(true);
      expect(
        rows.every((row) =>
          row.policyDisclosureKey.endsWith("confirmWithRecruiter"),
        ),
      ).toBe(true);
    }
    expect(
      (await companiesByPolicy(database, undefined, "yes", 100)).map(
        (row) => row.slug,
      ),
    ).toContain("policy-yes");
    expect(
      (
        await companiesByPolicy(
          database,
          undefined,
          "Synthetic policy yez",
          100,
        )
      ).map((row) => row.slug),
    ).toContain("policy-yes");
    // A fuzzy name match must not widen the approved-only filter.
    for (const status of ["pending", "retired"]) {
      await sql`update prepkit_companies set status=${status} where slug='policy-yes'`;
      expect(
        (
          await companiesByPolicy(
            database,
            undefined,
            "Synthetic policy yez",
            100,
          )
        ).map((row) => row.slug),
      ).not.toContain("policy-yes");
    }
    await sql`update prepkit_companies set status='approved' where slug='policy-yes'`;
  });

  it("returns ordered rounds, policy evidence, disclosure, staleness, salaries, and direct answers", async () => {
    const companyRow = await companyBySlug(database, "policy-some-rounds");
    expect(companyRow.interviewProcess.map((round) => round.name)).toEqual([
      "Screen",
      "Onsite",
    ]);
    expect(companyRow.policyStale).toBe(false);
    expect(companyRow.salaries[0]).toMatchObject({
      currency: "USD",
      sourcePublishedAt: "2026-09-19",
    });

    const created = await writeEditorial(database, {
      aggregate: "question",
      action: "create",
      actorId: ADMIN_ID,
      idempotencyKey: "create-related-question",
      reason: "Create question fixture",
      data: question("related-question"),
    });
    await sql`
      insert into prepkit_company_questions (company_id, question_id, direct_answer, sort_order)
      values (${companyRow.id}, ${created.id}, 'Front-loaded direct answer.', 2)
    `;
    const refreshed = await companyBySlug(database, "policy-some-rounds");
    expect(refreshed.relatedQuestions).toEqual([
      {
        slug: "related-question",
        title: "Synthetic related-question arrays challenge",
        directAnswer: "Front-loaded direct answer.",
      },
    ]);
    await sql`update prepkit_companies set verified_at='2020-01-01' where id=${companyRow.id}`;
    expect(
      (await companyBySlug(database, "policy-some-rounds")).policyStale,
    ).toBe(true);
  });

  it("enforces direct-answer boundaries and foreign keys", async () => {
    const companyRow = required(
      (
        await sql<{ id: string }[]>`select id from prepkit_companies limit 1`
      )[0],
    );
    const questionRow = required(
      (
        await sql<{ id: string }[]>`select id from prepkit_questions limit 1`
      )[0],
    );
    await expect(
      sql`insert into prepkit_company_questions values (${companyRow.id}, ${questionRow.id}, '', 0)`,
    ).rejects.toThrow();
    await expect(
      sql`insert into prepkit_company_questions values (${companyRow.id}, ${questionRow.id}, ${"x".repeat(501)}, 0)`,
    ).rejects.toThrow();
    await expect(
      sql`insert into prepkit_company_questions values ('00000000-0000-4000-8000-000000000099', ${questionRow.id}, 'answer', 0)`,
    ).rejects.toThrow();
  });

  it("returns approved question detail/topic/pattern/search reads and hides retired rows", async () => {
    const existing = await questionBySlug(database, "related-question");
    await writeEditorial(database, {
      aggregate: "question",
      action: "update",
      actorId: ADMIN_ID,
      idempotencyKey: "update-related-question",
      reason: "Update question fixture",
      id: existing.id,
      version: existing.version,
      data: {
        ...question("related-question"),
        title: "Synthetic related-question arrays challenge updated",
      },
    });
    const detail = await questionBySlug(database, "related-question");
    expect(detail.title).toContain("updated");
    expect(detail.policyDisclosureKey).toBe(
      "prepkit.companies.policy.confirmWithRecruiter",
    );
    expect(
      (await questionIndex(database, { topicId: "arrays", limit: 10 })).map(
        (row) => row.slug,
      ),
    ).toContain("related-question");
    expect(
      (
        await questionIndex(database, {
          patternId: "two-pointers",
          query: "arrays",
          limit: 10,
        })
      ).map((row) => row.slug),
    ).toContain("related-question");
    expect(
      (
        await questionIndex(database, {
          query: "Synthetic related question arrays chalenge",
          limit: 10,
        })
      ).map((row) => row.slug),
    ).toContain("related-question");
    await writeEditorial(database, {
      aggregate: "question",
      action: "retire",
      actorId: ADMIN_ID,
      idempotencyKey: "retire-related-question",
      reason: "Retire question fixture",
      id: detail.id,
      version: detail.version,
    });
    await expect(
      questionBySlug(database, "related-question"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // A fuzzy title match must not return the retired question.
    expect(
      (
        await questionIndex(database, {
          query: "Synthetic related question arrays chalenge",
          limit: 10,
        })
      ).map((row) => row.slug),
    ).not.toContain("related-question");
    await expect(
      companyBySlug(database, "missing-company"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("rejects unsourced yes, link-only bodies, blocked/mismatched sources, and NeetCode solution links", async () => {
    await expect(
      sql`insert into prepkit_companies
        (slug,name,allows_ai,ai_policy_notes,policy_source_url,source_published_at,verified_at,verification_status)
        values ('bad-yes','Bad yes','yes','notes','https://example.invalid','2026-01-01','2026-01-01','unverified')`,
    ).rejects.toThrow();
    const base = question("rights-question");
    await expect(
      writeEditorial(database, {
        aggregate: "question",
        action: "create",
        actorId: ADMIN_ID,
        idempotencyKey: "valid-neetcode-link-only",
        reason: "Create link-only metadata fixture",
        data: {
          ...base,
          slug: "valid-neetcode-link-only",
          body: null,
          sourceRepo: "neetcode-io",
          license: "non-redistributable",
          sourceCommit: null,
          lastSynced: null,
        },
      }),
    ).resolves.toMatchObject({ replayed: false });
    for (const values of [
      {
        ...base,
        slug: "link-body",
        sourceRepo: "neetcode-io",
        license: "non-redistributable",
        body: "copied",
        sourceCommit: null,
        lastSynced: null,
      },
      {
        ...base,
        slug: "solution-link",
        sourceRepo: "neetcode-io",
        license: "non-redistributable",
        body: null,
        externalUrl: "https://neetcode.io/problems/example",
        sourceCommit: null,
        lastSynced: null,
      },
      { ...base, slug: "license-mismatch", license: "cc-by-4.0" },
      { ...base, slug: "missing-sync", lastSynced: null },
    ]) {
      await expect(
        database.insert(schema.questions).values({
          ...values,
          lastSynced: values.lastSynced ? new Date(values.lastSynced) : null,
        } as never),
      ).rejects.toThrow();
    }
  });

  it("rechecks admin role, records verifier/time, replays idempotently, and rejects conflicts", async () => {
    await expect(
      writeEditorial(database, {
        aggregate: "company",
        action: "create",
        actorId: ADMIN_ID,
        idempotencyKey: "invalid-company-data",
        reason: "Reject invalid data",
        data: { ...company("invalid-company"), name: "" },
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      writeEditorial(database, {
        aggregate: "question",
        action: "retire",
        actorId: ADMIN_ID,
        idempotencyKey: "missing-retire-target",
        reason: "Reject missing target",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      writeEditorial(database, {
        aggregate: "company",
        action: "create",
        actorId: MEMBER_ID,
        idempotencyKey: "member-forbidden",
        reason: "Must fail",
        data: company("member-company"),
      }),
    ).rejects.toEqual(new EditorialError("FORBIDDEN"));

    const created = await writeEditorial(database, {
      aggregate: "company",
      action: "create",
      actorId: SECOND_ADMIN_ID,
      idempotencyKey: "admin-policy-create",
      reason: "Create audited company",
      data: { ...company("audited-company"), verifiedBy: SECOND_ADMIN_ID },
    });
    const replay = await writeEditorial(database, {
      aggregate: "company",
      action: "create",
      actorId: SECOND_ADMIN_ID,
      idempotencyKey: "admin-policy-create",
      reason: "Create audited company",
      data: { ...company("audited-company"), verifiedBy: SECOND_ADMIN_ID },
    });
    expect(replay).toEqual({ id: created.id, replayed: true });
    await expect(
      writeEditorial(database, {
        aggregate: "company",
        action: "create",
        actorId: SECOND_ADMIN_ID,
        idempotencyKey: "admin-policy-create",
        reason: "Different request",
        data: { ...company("audited-company-2"), verifiedBy: SECOND_ADMIN_ID },
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const audit = required(
      (
        await sql<{ actor_user_id: string; verified_at: Date }[]>`
      select actor_user_id, verified_at from prepkit_editorial_audit_events
      where entity_id=${created.id}
    `
      )[0],
    );
    expect(audit.actor_user_id).toBe(SECOND_ADMIN_ID);
    expect(new Date(audit.verified_at).toISOString()).toBe(
      "2026-09-21T00:00:00.000Z",
    );
    await expect(
      sql`update prepkit_editorial_audit_events set reason='changed' where entity_id=${created.id}`,
    ).rejects.toThrow();
  });

  it("handles update/retire version rules and makes writes immediately visible", async () => {
    const row = required(
      (
        await sql<{ id: string; version: number }[]>`
      select id, version from prepkit_companies where slug='audited-company'
    `
      )[0],
    );
    await expect(
      writeEditorial(database, {
        aggregate: "company",
        action: "update",
        actorId: SECOND_ADMIN_ID,
        idempotencyKey: "bad-version-update",
        reason: "Stale version",
        id: row.id,
        version: row.version + 1,
        data: {
          ...company("audited-company"),
          name: "Changed",
          verifiedBy: SECOND_ADMIN_ID,
        },
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await writeEditorial(database, {
      aggregate: "company",
      action: "update",
      actorId: SECOND_ADMIN_ID,
      idempotencyKey: "good-version-update",
      reason: "Current version",
      id: row.id,
      version: row.version,
      data: {
        ...company("audited-company"),
        name: "Changed",
        verifiedBy: SECOND_ADMIN_ID,
      },
    });
    expect((await companyBySlug(database, "audited-company")).name).toBe(
      "Changed",
    );
    await writeEditorial(database, {
      aggregate: "company",
      action: "retire",
      actorId: SECOND_ADMIN_ID,
      idempotencyKey: "retire-company",
      reason: "Retire fixture",
      id: row.id,
      version: row.version + 1,
    });
    await expect(
      companyBySlug(database, "audited-company"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      writeEditorial(database, {
        aggregate: "question",
        action: "retire",
        actorId: SECOND_ADMIN_ID,
        idempotencyKey: "bad-target",
        reason: "Missing target",
        id: "16000000-0000-4000-8000-000000000099",
        version: 1,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      writeEditorial(database, {
        aggregate: "question",
        action: "update",
        actorId: SECOND_ADMIN_ID,
        idempotencyKey: "missing-data",
        reason: "Missing data",
        id: row.id,
        version: 1,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("runs the reviewed seed idempotently and never inserts an unverified yes", async () => {
    for (let run = 0; run < 2; run += 1) {
      execFileSync(
        process.execPath,
        ["scripts/seed-prepkit-company-policies.mjs"],
        {
          cwd: process.cwd(),
          env: { ...process.env, DATABASE_URL: databaseUrl },
          stdio: "pipe",
        },
      );
    }
    const count = required(
      (
        await sql<{ total: number }[]>`
      select count(*)::int as total from prepkit_companies where policy_evidence <> '[]'::jsonb
    `
      )[0],
    );
    expect(count.total).toBeGreaterThanOrEqual(8);
    const unsafe =
      await sql`select id from prepkit_companies where verification_status='unverified' and allows_ai='yes'`;
    expect(unsafe).toHaveLength(0);
  });
});
