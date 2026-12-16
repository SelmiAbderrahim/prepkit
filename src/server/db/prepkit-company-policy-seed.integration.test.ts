// @vitest-environment node
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { applyTestSchema } from "@/test/db-schema";

const runFile = promisify(execFile);
const databaseUrl = process.env.TEST_DATABASE_URL;
let sql: ReturnType<typeof postgres>;

async function seed() {
  return runFile(
    process.execPath,
    ["scripts/seed-prepkit-company-policies.mjs"],
    {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: databaseUrl, TZ: "UTC" },
      timeout: 30_000,
    },
  );
}

async function snapshot() {
  const [row] = await sql<
    Array<{
      companies: number;
      evidence: number;
      audits: number;
      questions: number;
      digest: string;
    }>
  >`
    select
      (select count(*)::int from prepkit_companies) as companies,
      (select coalesce(sum(jsonb_array_length(policy_evidence)), 0)::int from prepkit_companies) as evidence,
      (select count(*)::int from prepkit_editorial_audit_events
        where actor_user_id='7621d06a-dfd8-5f20-90c2-f1d556dcfddb') as audits,
      (select count(*)::int from prepkit_company_questions) as questions,
      (select md5(string_agg(to_jsonb(c)::text, '' order by slug)) from prepkit_companies c) as digest
  `;
  if (!row) throw new Error("Company seed snapshot was not returned");
  return row;
}

beforeAll(async () => {
  if (!databaseUrl)
    throw new Error(
      "TEST_DATABASE_URL is required for the PrepKit company policy seed integration suite",
    );
  sql = postgres(databaseUrl, { max: 4, prepare: false });
}, 30_000);

beforeEach(async () => {
  await applyTestSchema(sql);
  await sql`
    insert into prepkit_companies
      (slug, name, interview_process, allows_ai, ai_policy_notes,
       policy_source_url, policy_evidence, source_published_at, verified_at,
       verification_status, policy_stale_days, salaries, status, search_text)
    values
      ('google', 'Historical Google', '[]'::jsonb, 'unknown', 'Historical fixture.',
       'https://example.invalid/historical-policy',
       ${sql.json([
         {
           sourceUrl: "https://example.invalid/historical-policy",
           sourcePublishedAt: "2020-01-01",
           evidenceStatus: "unverified",
           contentHash: `sha256:${"d".repeat(64)}`,
         },
       ])},
       '2020-01-01', '2020-01-01', 'unverified', 1, '[]'::jsonb,
       'approved', 'Historical Google')
  `;
});

afterAll(async () => {
  await sql?.end({ timeout: 5 });
});

describe.sequential("prompt 08 company policy seed", () => {
  it("serializes concurrent seeders, preserves history and replays exactly", async () => {
    const runs = await Promise.all([seed(), seed()]);
    expect(runs.every((run) => run.stdout.includes("Seeded 25"))).toBe(true);

    const first = await snapshot();
    // 1 historical fixture + 23 baseline rows + 1 Canonical row + 7 operator
    // refreshes from 2026-12-10 + 9 prompt 65 FDE rows (5 new companies).
    // Superseded observations keep their evidence.
    expect(first).toMatchObject({
      companies: 25,
      evidence: 41,
      audits: 25,
      questions: 0,
    });
    const [google] = await sql<Array<{ evidence: unknown[] }>>`
      select policy_evidence as evidence from prepkit_companies where slug='google'
    `;
    expect(google?.evidence[0]).toMatchObject({
      sourceUrl: "https://example.invalid/historical-policy",
      sourcePublishedAt: "2020-01-01",
    });

    await seed();
    expect(await snapshot()).toEqual(first);
  });

  it("keeps a verified stated rule when another source is silent on AI use", async () => {
    await seed();
    const rows = await sql<
      Array<{
        slug: string;
        allows_ai: string;
        verification_status: string;
        rounds: Array<{ allowsAI: string; sourceUrl?: string }>;
      }>
    >`
      select slug, allows_ai, verification_status, interview_process as rounds
      from prepkit_companies where slug in ('anthropic', 'openai', 'palantir')
      order by slug
    `;
    const bySlug = new Map(rows.map((row) => [row.slug, row]));
    // Anthropic's verified primary source states a take-home rule. Its
    // prompt 65 job posting says nothing about AI use (unknown, unverified):
    // that silence is kept as a round, but it does not erase the stated rule.
    expect(bySlug.get("anthropic")).toMatchObject({
      allows_ai: "some_rounds",
      verification_status: "verified",
    });
    expect(
      bySlug
        .get("anthropic")
        ?.rounds.some(
          (round) =>
            round.allowsAI === "unknown" &&
            round.sourceUrl ===
              "https://job-boards.greenhouse.io/anthropic/jobs/5302966008",
        ),
    ).toBe(true);
    // Companies with no verified stated rule stay unknown.
    expect(bySlug.get("openai")?.allows_ai).toBe("unknown");
    expect(bySlug.get("palantir")?.allows_ai).toBe("unknown");
  });

  it("rolls back the company update when its audit write fails", async () => {
    await seed();
    await sql`update prepkit_companies set name='Rollback sentinel' where slug='google'`;
    await sql`
      create function prompt09_fail_company_audit() returns trigger language plpgsql as $$
      begin
        if new.actor_user_id='7621d06a-dfd8-5f20-90c2-f1d556dcfddb' then
          raise exception 'synthetic audit refusal';
        end if;
        return new;
      end $$
    `;
    await sql`
      create trigger prompt09_fail_company_audit before insert on prepkit_editorial_audit_events
      for each row execute function prompt09_fail_company_audit()
    `;

    await expect(seed()).rejects.toThrow();
    const [company] = await sql<Array<{ name: string; version: number }>>`
      select name, version from prepkit_companies where slug='google'
    `;
    expect(company).toMatchObject({ name: "Rollback sentinel", version: 2 });
    expect((await snapshot()).audits).toBe(25);
  });
});
