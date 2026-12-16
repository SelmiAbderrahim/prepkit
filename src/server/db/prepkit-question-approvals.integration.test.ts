/** @vitest-environment node */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  QuestionApprovalError,
  applyQuestionApprovals,
} from "../../../scripts/prepkit-seed/question-approvals";
import { approveQuestionSlugs } from "../../../scripts/prepkit-seed/question-approved-slugs";
import {
  assertDecisionPrepared,
  readQuestionReferenceInputs,
  verifyQuestionReferences,
} from "../../../scripts/prepkit-seed/question-references";
import { applyRoadmapSeed } from "../../../scripts/prepkit-seed/roadmaps";
import { applyTestSchema } from "../../test/db-schema";
import { runSourceSync } from "../prepkit/ingestion";
import { createRecordedFetcher } from "../prepkit/ingestion-fetch";
import * as schema from "./schema";

/**
 * Prompt 61 owner decision D2: the 75 Grind 75 questions are approved
 * through the audited editorial service after every source, manifest,
 * ledger and provenance check passes. Real reviewed inputs, real recording.
 */
const serverUrl = process.env.TEST_DATABASE_URL;
// The suite works in its own database, so the CLI subprocesses it starts can
// never touch the database the other suites share.
const DATABASE = `question_approvals_${process.pid}`;
let databaseUrl = "";
const ACTOR = "61075000-0000-4000-8000-000000000101";
const MEMBER = "61075000-0000-4000-8000-000000000102";
const DECISION = "grind-75-2026-10-02";
const recordings = "data/prepkit-seed/repository-recordings";
const load = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const approvals = load("data/prepkit-seed/question-approvals.json");
const manifest = load("data/prepkit-seed/repository-catalog.json");
const roadmapDefinitions = load("data/prepkit-seed/roadmap-definitions.json");
const inputs = {
  decisionId: DECISION,
  manifest,
  roadmapDefinitions,
  recordings,
};

let sql: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle<typeof schema>>;

async function snapshot() {
  const [row] = await sql`
    select
      (select md5(string_agg(row_to_json(q)::text, ',' order by q.id)) from prepkit_questions q) as questions,
      (select count(*)::int from prepkit_questions where status = 'approved') as approved,
      (select count(*)::int from prepkit_editorial_audit_events where aggregate = 'question') as audits,
      (select md5(string_agg(row_to_json(d)::text, ',' order by d.id)) from prepkit_derived_records d) as derived
  `;
  return row as {
    questions: string;
    approved: number;
    audits: number;
    derived: string;
  };
}
const provenance = () => sql`
  select md5(string_agg(concat_ws('|', id, slug, title, body, topic_id,
    pattern_id, difficulty, external_url, source, license, source_repo,
    source_commit, last_synced, attribution::text, list_memberships::text),
    ',' order by id)) as hash
  from prepkit_questions`;

async function refused(raw: unknown, actor = ACTOR) {
  try {
    await applyQuestionApprovals(db as never, actor, raw, inputs);
  } catch (error) {
    return error;
  }
  throw new Error("expected a refusal");
}

async function syncQuestions() {
  return runSourceSync(db as never, {
    sourceId: "tech-interview-handbook",
    trigger: "cli",
    fetcher: createRecordedFetcher(recordings),
    now: () => new Date("2026-10-04T12:00:00.000Z"),
  });
}

beforeAll(async () => {
  if (!serverUrl)
    throw new Error("TEST_DATABASE_URL is required for question approvals");
  const target = new URL(serverUrl);
  if (!["localhost", "127.0.0.1"].includes(target.hostname))
    throw new Error("TEST_DATABASE_URL must target a local disposable server");
  const admin = postgres(serverUrl, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database ${DATABASE}`);
  await admin.end();
  target.pathname = `/${DATABASE}`;
  databaseUrl = target.toString();
  sql = postgres(databaseUrl, { prepare: false, max: 4, onnotice: () => {} });
  db = drizzle(sql, { schema });
}, 60_000);

beforeEach(async () => {
  await applyTestSchema(sql);
  // Registries, then the base question patterns from the policy seed.
  for (const script of [
    "scripts/seed-prepkit-registries.mjs",
    "scripts/seed-prepkit-company-policies.mjs",
  ])
    execFileSync(process.execPath, [script], {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: "pipe",
    });
  await sql`insert into users (id, email, email_verified) values
    (${ACTOR}, 'p61-approval-admin@example.invalid', true),
    (${MEMBER}, 'p61-approval-member@example.invalid', true)`;
  await db.insert(schema.memberRoles).values({ userId: ACTOR, role: "admin" });
}, 60_000);

afterAll(async () => {
  await sql?.end({ timeout: 5 });
  if (databaseUrl && serverUrl) {
    const admin = postgres(serverUrl, { max: 1, onnotice: () => {} });
    await admin.unsafe(`drop database if exists ${DATABASE} with (force)`);
    await admin.end();
  }
});

describe.sequential("prompt 61 Grind 75 question approvals", () => {
  it("refuses every question before the pinned source is synced", async () => {
    const error = (await refused(approvals)) as QuestionApprovalError;
    expect(error).toBeInstanceOf(QuestionApprovalError);
    expect(error.code).toBe("question-approval-review-required");
    const report = error.report as { questions: { problems: string[] }[] };
    expect(report.questions).toHaveLength(75);
    expect(
      report.questions.every((q) =>
        q.problems.includes("derived-record-missing"),
      ),
    ).toBe(true);
  });

  it("syncs the pinned handbook recording; every question stays pending", async () => {
    const outcome = await syncQuestions();
    expect(outcome.status).toBe("succeeded");
    const [{ pending, with_body: withBody }] = (await sql`
      select count(*)::int as pending,
        count(*) filter (where body is not null)::int as with_body
      from prepkit_questions
      where status = 'pending' and source_repo = 'tech-interview-handbook'
    `) as unknown as [{ pending: number; with_body: number }];
    expect(pending).toBe(75);
    expect(withBody).toBe(0);
  }, 60_000);

  it("refuses stale and mismatched prompt 06 plans before an approval can write", async () => {
    const before = await snapshot();
    const references = load("data/prepkit-seed/question-references.json");
    const currentInputs = await readQuestionReferenceInputs();
    const staleInputs = structuredClone(currentInputs);
    staleInputs.hashes.relations = "f".repeat(64);

    await expect(
      verifyQuestionReferences(references, staleInputs),
    ).rejects.toMatchObject({ code: "question-references-stale" });

    // OD-3X-03: the checked-in plan stages D2 because no link is verified.
    expect(() =>
      assertDecisionPrepared(references, approvals, DECISION),
    ).toThrowError(
      expect.objectContaining({
        code: "question-references-decision-mismatch",
      }),
    );
    const mismatched = structuredClone(references);
    for (const question of mismatched.questions)
      if (question.resolution === "staged-unverified-link") {
        question.resolution = "approve-under-decision";
        question.decision = DECISION;
        question.link.status = "healthy";
        question.link.checkedAt = new Date().toISOString();
      }
    expect(() =>
      assertDecisionPrepared(mismatched, approvals, DECISION),
    ).not.toThrow();
    mismatched.questions.find(
      (question: { decision: string | null }) => question.decision === DECISION,
    ).resolution = "pending-owner-decision";
    expect(() =>
      assertDecisionPrepared(mismatched, approvals, DECISION),
    ).toThrowError(
      expect.objectContaining({
        code: "question-references-decision-mismatch",
      }),
    );
    expect(await snapshot()).toEqual(before);
  }, 60_000);

  it("routes both approval CLIs through the prompt 06 reference guard before database writes", async () => {
    const temp = mkdtempSync(join(tmpdir(), "qref07-approve-"));
    const approved = load("data/prepkit-seed/approved.json");
    approved.find(
      (entry: { data?: { slug?: string } }) =>
        entry.data?.slug === "array-cheatsheet-for-coding-interviews",
    ).data.tags = [];
    const approvedFile = join(temp, "approved.json");
    writeFileSync(approvedFile, `${JSON.stringify(approved)}\n`);
    const before = await snapshot();
    try {
      for (const command of ["question-approve", "question-approve-dry-run"]) {
        const result = spawnSync(
          process.execPath,
          [
            "scripts/run-prepkit-ingestion.mjs",
            "scripts/prepkit-seed/cli.ts",
            command,
            `--approved=${approvedFile}`,
            `--decision=${DECISION}`,
          ],
          {
            cwd: process.cwd(),
            env: {
              ...process.env,
              DATABASE_URL: databaseUrl,
              PREPKIT_SEED_ACTOR_ID: ACTOR,
              TZ: "UTC",
            },
            encoding: "utf8",
          },
        );
        expect(result.status).toBe(1);
        expect(result.stderr).toContain("question-relation-listing-unreviewed");
        expect(await snapshot()).toEqual(before);
      }
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }, 60_000);

  it("replays the proof script refusal branch without changing the database", async () => {
    await syncQuestions();
    const before = await snapshot();
    for (const command of ["question-approve-dry-run", "question-approve"]) {
      const result = spawnSync(
        process.execPath,
        [
          "scripts/run-prepkit-ingestion.mjs",
          "scripts/prepkit-seed/cli.ts",
          command,
          `--decision=${DECISION}`,
        ],
        {
          cwd: process.cwd(),
          env: {
            ...process.env,
            DATABASE_URL: databaseUrl,
            PREPKIT_SEED_ACTOR_ID: ACTOR,
            TZ: "UTC",
          },
          encoding: "utf8",
        },
      );
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("question-references-decision-mismatch");
      expect(await snapshot()).toEqual(before);
    }
  }, 60_000);

  it("rejects a non-admin actor, an altered collection and an altered identity", async () => {
    await syncQuestions();
    expect(await refused(approvals, MEMBER)).toMatchObject({
      code: "seed-admin-required",
    });
    const missing = structuredClone(approvals);
    missing.decisions[0].entries.pop();
    expect(await refused(missing)).toMatchObject({
      code: "approval-collection-mismatch",
    });
    const altered = structuredClone(approvals);
    altered.decisions[0].entries[0].title = "Edited title";
    altered.decisions[0].entries[1].difficulty = "hard";
    const error = (await refused(altered)) as QuestionApprovalError;
    const questions = (error.report as { questions: { problems: string[] }[] })
      .questions;
    expect(questions[0]?.problems).toEqual(
      expect.arrayContaining(["recording-fields", "manifest-identity"]),
    );
    expect(questions[1]?.problems).toEqual(
      expect.arrayContaining(["recording-fields"]),
    );
    const fields = structuredClone(approvals);
    fields.decisions[0].allowedFields.push("body");
    expect(await refused(fields)).toMatchObject({
      code: "approval-source-mismatch",
    });
    expect(await snapshot()).toMatchObject({ approved: 0, audits: 0 });
  }, 60_000);

  it("refuses all 75 when one stored row drifts from the ledger boundary", async () => {
    await syncQuestions();
    const before = await snapshot();
    await sql`update prepkit_questions
      set attribution = jsonb_set(attribution, '{party}', '"Someone else"')
      where slug = 'two-sum'`;
    const error = (await refused(approvals)) as QuestionApprovalError;
    const questions = (
      error.report as { questions: { slug: string; problems: string[] }[] }
    ).questions;
    expect(questions.find((q) => q.slug === "two-sum")?.problems).toEqual([
      "attribution",
    ]);
    await sql`update prepkit_questions
      set attribution = jsonb_set(attribution, '{party}', '"Yangshun Tay"')
      where slug = 'two-sum'`;
    await sql`update prepkit_questions set status = 'retired' where slug = 'lru-cache'`;
    const retired = (await refused(approvals)) as QuestionApprovalError;
    expect(
      (
        retired.report as { questions: { slug: string; problems: string[] }[] }
      ).questions.find((q) => q.slug === "lru-cache")?.problems,
    ).toEqual(["retired"]);
    await sql`update prepkit_questions set status = 'pending' where slug = 'lru-cache'`;
    const after = await snapshot();
    expect(after.approved).toBe(before.approved);
    expect(after.audits).toBe(before.audits);
  }, 60_000);

  it("dry run reports 75 approvals and writes nothing", async () => {
    await syncQuestions();
    const before = await snapshot();
    const result = await applyQuestionApprovals(db as never, ACTOR, approvals, {
      ...inputs,
      dryRun: true,
    });
    expect(result).toMatchObject({ dryRun: true, total: 75, approved: 75 });
    expect(await snapshot()).toEqual(before);
  }, 60_000);

  it("rolls back the complete approval import when an audit write fails", async () => {
    await syncQuestions();
    const before = await snapshot();
    await sql.unsafe(`
      create function qref07_reject_question_audit() returns trigger
      language plpgsql as $$ begin
        if new.aggregate = 'question' then
          raise exception 'qref07 synthetic audit failure';
        end if;
        return new;
      end $$;
      create trigger qref07_reject_question_audit
      before insert on prepkit_editorial_audit_events
      for each row execute function qref07_reject_question_audit();
    `);
    try {
      await expect(
        applyQuestionApprovals(db as never, ACTOR, approvals, inputs),
      ).rejects.toThrow(
        'Failed query: insert into "prepkit_editorial_audit_events"',
      );
    } finally {
      await sql.unsafe(`
        drop trigger if exists qref07_reject_question_audit
          on prepkit_editorial_audit_events;
        drop function if exists qref07_reject_question_audit();
      `);
    }
    expect(await snapshot()).toEqual(before);
  }, 60_000);

  it("approves the 75 with one audit row each, keeps provenance, and replays as a no-op", async () => {
    await syncQuestions();
    const [kept] = (await provenance()) as unknown as [{ hash: string }];
    const result = await applyQuestionApprovals(
      db as never,
      ACTOR,
      approvals,
      inputs,
    );
    expect(result).toMatchObject({ total: 75, approved: 75 });
    expect(await provenance()).toEqual([kept]);
    const audits = await sql`
      select a.action, a.reason, a.actor_user_id
      from prepkit_editorial_audit_events a
      join prepkit_questions q on q.id = a.entity_id
      where a.aggregate = 'question' and q.status = 'approved'`;
    expect(audits).toHaveLength(75);
    for (const audit of audits) {
      expect(audit.action).toBe("update");
      expect(audit.actor_user_id).toBe(ACTOR);
      expect(audit.reason).toMatch(/^Owner decision 2026-10-02 \(grind-75/);
      expect(audit.reason).toMatch(/LeetCode HEAD returns 403/);
    }
    const before = await snapshot();
    const replay = await applyQuestionApprovals(
      db as never,
      ACTOR,
      approvals,
      inputs,
    );
    expect(replay).toMatchObject({ approved: 0, alreadyApproved: 75 });
    expect(await snapshot()).toEqual(before);
    // Nothing outside the decision was approved.
    const [{ other }] = (await sql`
      select count(*)::int as other from prepkit_questions
      where status = 'approved' and not (list_memberships ? 'grind_75')
    `) as unknown as [{ other: number }];
    expect(other).toBe(0);
  }, 60_000);

  it("leaves no Grind 75 question unresolved for the roadmap seed", async () => {
    await syncQuestions();
    await applyQuestionApprovals(db as never, ACTOR, approvals, inputs);
    const grind = roadmapDefinitions.roadmaps.find(
      (roadmap: { slug: string }) => roadmap.slug === "grind-75-by-topic",
    );
    const result = await applyRoadmapSeed(
      db as never,
      ACTOR,
      { ...roadmapDefinitions, roadmaps: [grind] },
      { dryRun: true, recordings },
    );
    const [outcome] = result.roadmaps as Array<{
      unresolved?: { kind: string }[];
    }>;
    // Only the handbook guide listings (pending in this fixture) remain.
    expect(
      outcome?.unresolved?.filter((target) => target.kind === "question"),
    ).toEqual([]);
  }, 60_000);

  it("approves the published slugs on a new database and replays as a no-op", async () => {
    await syncQuestions();
    const before = await snapshot();
    const [unchanged] = await provenance();
    const file = { version: 1, slugs: ["two-sum", "3sum"] };
    const apply = (raw: unknown, actor = ACTOR) =>
      approveQuestionSlugs(db as never, actor, raw, manifest);

    await expect(
      apply({ version: 1, slugs: ["two-sum", "no-such-question"] }),
    ).rejects.toThrow("question-slugs-missing");
    await expect(apply(file, MEMBER)).rejects.toThrow();
    expect(await snapshot()).toEqual(before);

    expect(await apply(file)).toEqual({
      total: 2,
      approved: 2,
      alreadyApproved: 0,
    });
    expect(await apply(file)).toEqual({
      total: 2,
      approved: 0,
      alreadyApproved: 2,
    });
    const after = await snapshot();
    expect(after.approved).toBe(before.approved + 2);
    expect(after.audits).toBe(before.audits + 2);
    expect((await provenance())[0]).toEqual(unchanged);
  }, 60_000);

  it("refuses a published slug whose stored record was changed", async () => {
    await syncQuestions();
    await sql`update prepkit_questions set body = 'x' where slug = 'two-sum'`;
    await expect(
      approveQuestionSlugs(
        db as never,
        ACTOR,
        { version: 1, slugs: ["two-sum"] },
        manifest,
      ),
    ).rejects.toThrow("question-slugs-review-required");
  }, 60_000);
});
