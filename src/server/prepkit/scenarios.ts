import "server-only";

import type {
  InterviewSettings,
  InterviewTranscriptTurn,
  RubricCriterionResult,
} from "@/lib/prepkit/interview";
import { roundAssistantPrompt } from "@/lib/prepkit/prompts/ai-round";
import type { QuestionPlan } from "@/lib/prepkit/question-plan";
import { RUBRIC_VERSION } from "@/lib/prepkit/rubric";
import {
  type DirectGrade,
  type ReviewGrade,
  type ScenarioFindings,
  directGrade,
  findingsText,
  pairFindings,
  reviewGrade,
  scenarioFindings,
  verifiedRoundDimensions,
} from "@/lib/prepkit/scenarios";
import type { db as defaultDb } from "@/server/db/client";
import {
  interviewSessions,
  interviewTurns,
  scenarioAttempts,
  scenarios,
} from "@/server/db/schema";
import { and, asc, desc, eq, sql } from "drizzle-orm";

import { createInterview } from "./interview";
import { recordRubricScores } from "./rubric-scores";

/**
 * AI-allowed round practice (prompt 67, Phase 5). Every function takes the
 * member from the verified session. A scenario's answer key leaves the
 * server only after the member's findings are stored, and never for a
 * scenario the member may not open (R.12). No model is called here.
 */
type Database = typeof defaultDb;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type ScenarioRow = typeof scenarios.$inferSelect;
type AttemptRow = typeof scenarioAttempts.$inferSelect;
type Locale = InterviewSettings["language"];

export class RoundError extends Error {
  constructor(readonly code: "BAD_REQUEST" | "NOT_FOUND" | "CONFLICT") {
    super(code);
    this.name = "RoundError";
  }
}

/** Key-order independent JSON: jsonb does not keep insertion order. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`,
      )
      .join(",")}}`;
  return JSON.stringify(value);
}

const copyFor = <T>(copies: Record<string, T>, locale: Locale): T =>
  (copies[locale] ?? copies.en) as T;

// ── Library (R.10) ─────────────────────────────────────────────────────────

export type ScenarioSummary = {
  slug: string;
  mode: ScenarioRow["mode"];
  language: string;
  difficulty: string;
  starter: boolean;
  title: string;
  defectCount: number;
};

/** Approved scenarios for the public library, starters first. */
export async function scenarioLibrary(
  db: Database,
  locale: Locale,
): Promise<ScenarioSummary[]> {
  // Only the listed columns: never the code, the briefs or the answer key.
  const rows = await db
    .select({
      slug: scenarios.slug,
      mode: scenarios.mode,
      language: scenarios.language,
      difficulty: scenarios.difficulty,
      starter: scenarios.starter,
      title: sql<string>`coalesce(${scenarios.copies}->${locale}->>'title', ${scenarios.copies}->'en'->>'title')`,
      defectCount: sql<number>`jsonb_array_length(${scenarios.answerKey}->'defects')::int`,
    })
    .from(scenarios)
    .where(eq(scenarios.status, "approved"))
    .orderBy(
      desc(scenarios.starter),
      sql`case ${scenarios.difficulty} when 'easy' then 0 when 'medium' then 1 else 2 end`,
      asc(scenarios.slug),
    );
  return rows;
}

/** True when at least one approved scenario exists (R.11 register link). */
export async function hasApprovedScenario(db: Database) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(scenarios)
    .where(eq(scenarios.status, "approved"));
  return (row?.n ?? 0) > 0;
}

async function approvedScenario(db: Database | Tx, slug: string) {
  const [row] = await db
    .select()
    .from(scenarios)
    .where(and(eq(scenarios.slug, slug), eq(scenarios.status, "approved")))
    .limit(1);
  if (!row) throw new RoundError("NOT_FOUND");
  return row;
}

// ── Start and context (R.6, R.7, R.12) ─────────────────────────────────────

/**
 * Open a round on a scenario: one `ai_round` practice session and an
 * attempt row. A retried start with the same request id returns the same
 * attempt.
 */
export async function startRound(
  db: Database,
  userId: string,
  input: { slug: string; requestId: string; model: string; language: Locale },
) {
  const row = await approvedScenario(db, input.slug);
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(scenarioAttempts)
      .where(
        and(
          eq(scenarioAttempts.userId, userId),
          eq(scenarioAttempts.requestId, input.requestId),
        ),
      )
      .limit(1);
    if (existing) {
      if (existing.scenarioId !== row.id) throw new RoundError("CONFLICT");
      return { attemptId: existing.id, sessionId: existing.sessionId };
    }
    const copy = copyFor(row.copies, input.language);
    const plan: QuestionPlan = {
      version: 1,
      items: [
        {
          id: "q1",
          text: copy.brief,
          followUps: [],
          dimension: null,
          source: { kind: "generated", id: null, topicId: null },
        },
      ],
    };
    const created = await createInterview(
      userId,
      {
        requestId: input.requestId,
        mode: "technical",
        persona: "neutral",
        language: input.language,
        companyId: null,
        provider: "openrouter",
        model: input.model,
      },
      tx as unknown as Database,
      { kind: "ai_round", plan },
    );
    const [attempt] = await tx
      .insert(scenarioAttempts)
      .values({
        userId,
        scenarioId: row.id,
        sessionId: created.session.id,
        requestId: input.requestId,
      })
      .returning();
    if (!attempt) throw new RoundError("CONFLICT");
    return { attemptId: attempt.id, sessionId: attempt.sessionId };
  });
}

async function ownedAttempt(
  db: Database | Tx,
  userId: string,
  attemptId: string,
) {
  const [row] = await db
    .select({ attempt: scenarioAttempts, scenario: scenarios })
    .from(scenarioAttempts)
    .innerJoin(scenarios, eq(scenarios.id, scenarioAttempts.scenarioId))
    .where(
      and(
        eq(scenarioAttempts.id, attemptId),
        eq(scenarioAttempts.userId, userId),
      ),
    )
    .limit(1);
  if (!row) throw new RoundError("NOT_FOUND");
  return row;
}

/** The answer key, in the member's language. */
function answerKey(row: ScenarioRow, locale: Locale) {
  return {
    defects: row.answerKey.defects.map((defect) => ({
      id: defect.id,
      lines: defect.lines,
      type: defect.type,
      severity: defect.severity,
      why: copyFor(defect.why, locale),
      fixes: copyFor(defect.fixes, locale),
    })),
    verificationPlan: copyFor(row.answerKey.verificationPlan, locale),
  };
}

/**
 * What the member works from: the task, the code and, for direct-and-
 * verify, the phase goals and the simulated assistant's system prompt
 * (which carries the scripted flaws; the browser needs it to call the model
 * with the member's key). The answer key is included only once findings
 * are stored.
 */
export async function roundContext(
  db: Database,
  userId: string,
  attemptId: string,
  locale: Locale,
) {
  const { attempt, scenario } = await ownedAttempt(db, userId, attemptId);
  const copy = copyFor(scenario.copies, locale);
  // The flaws already travel inside the assistant prompt; the grader needs
  // them to judge whether the member caught each one.
  const phases = (scenario.script ?? []).map((phase) => ({
    phase: phase.phase,
    goal: copyFor(phase.goal, locale),
    flaws: phase.flaws,
  }));
  return {
    attemptId: attempt.id,
    sessionId: attempt.sessionId,
    slug: scenario.slug,
    mode: scenario.mode,
    language: scenario.language,
    difficulty: scenario.difficulty,
    title: copy.title,
    brief: copy.brief,
    code: scenario.code,
    phases,
    system:
      scenario.mode === "direct_verify"
        ? roundAssistantPrompt({
            language: scenario.language,
            brief: copyFor(scenario.copies, "en").brief,
            code: scenario.code,
            phases: (scenario.script ?? []).map((phase) => ({
              phase: phase.phase,
              goal: copyFor(phase.goal, "en"),
              flaws: phase.flaws,
            })),
          })
        : null,
    findings: attempt.findings,
    findingsAt: attempt.findingsAt?.toISOString() ?? null,
    answerKey:
      attempt.findingsAt || attempt.gradedAt
        ? answerKey(scenario, locale)
        : null,
    pairing:
      attempt.findings && scenario.mode === "review"
        ? pairFindings(attempt.findings.findings, scenario.answerKey.defects)
        : null,
    report: attempt.report,
  };
}

/**
 * Store a review round's findings once. They never change afterwards: a
 * retry with the same findings is accepted, different findings conflict.
 * Only then is the answer key released with the line-range pairing.
 */
export async function submitFindings(
  db: Database,
  userId: string,
  input: { attemptId: string; findings: ScenarioFindings; locale: Locale },
  now = new Date(),
) {
  const parsed = scenarioFindings.safeParse(input.findings);
  if (!parsed.success) throw new RoundError("BAD_REQUEST");
  return db.transaction(async (tx) => {
    const [locked] = await tx
      .select()
      .from(scenarioAttempts)
      .where(
        and(
          eq(scenarioAttempts.id, input.attemptId),
          eq(scenarioAttempts.userId, userId),
        ),
      )
      .for("update");
    if (!locked) throw new RoundError("NOT_FOUND");
    const { scenario } = await ownedAttempt(tx, userId, input.attemptId);
    if (scenario.mode !== "review") throw new RoundError("BAD_REQUEST");
    if (locked.findingsAt) {
      if (canonical(locked.findings) !== canonical(parsed.data))
        throw new RoundError("CONFLICT");
    } else {
      await tx
        .update(scenarioAttempts)
        .set({ findings: parsed.data, findingsAt: now })
        .where(eq(scenarioAttempts.id, locked.id));
    }
    return {
      answerKey: answerKey(scenario, input.locale),
      pairing: pairFindings(parsed.data.findings, scenario.answerKey.defects),
      memberText: findingsText(parsed.data),
    };
  });
}

// ── Grading (R.6, R.7, R.8) ────────────────────────────────────────────────

async function sessionTurns(tx: Tx, sessionId: string) {
  return (await tx
    .select({
      id: interviewTurns.id,
      role: interviewTurns.role,
      content: interviewTurns.content,
    })
    .from(interviewTurns)
    .where(eq(interviewTurns.sessionId, sessionId))
    .orderBy(asc(interviewTurns.sequence))) as InterviewTranscriptTurn[];
}

/** Attach each verified quote to the member turn that contains it. */
function withTurns(
  dimensions: Record<
    string,
    { status: string; score: number | null; evidence: string[]; tips: string[] }
  >,
  turns: InterviewTranscriptTurn[],
): Record<string, RubricCriterionResult> {
  const member = turns.filter((turn) => turn.role === "user");
  return Object.fromEntries(
    Object.entries(dimensions).map(([key, item]) => {
      if (item.status !== "assessed")
        return [
          key,
          {
            status: "not_assessed",
            score: null,
            evidence: [],
            tips: item.tips,
          },
        ];
      const evidence = item.evidence.flatMap((excerpt) => {
        const turn = member.find((candidate) =>
          candidate.content.includes(excerpt),
        );
        return turn ? [{ turnId: turn.id, excerpt }] : [];
      });
      return [
        key,
        evidence.length === item.evidence.length
          ? { status: "assessed", score: item.score, evidence, tips: item.tips }
          : {
              status: "not_assessed",
              score: null,
              evidence: [],
              tips: item.tips,
            },
      ];
    }),
  ) as Record<string, RubricCriterionResult>;
}

/**
 * Accept the browser's grade of a round. Review mode: the stored findings
 * must be the session's accepted member message, the judged pairs must be
 * exactly the line-range pairing, and every quote must come from the
 * member's own text. Direct-and-verify: quotes come from the member's
 * messages. Writes the report and the round dimensions to rubric history.
 */
export async function gradeRound(
  db: Database,
  userId: string,
  input: { attemptId: string; grade: unknown; promptVersion: string },
  now = new Date(),
) {
  return db.transaction(async (tx) => {
    const [locked] = await tx
      .select()
      .from(scenarioAttempts)
      .where(
        and(
          eq(scenarioAttempts.id, input.attemptId),
          eq(scenarioAttempts.userId, userId),
        ),
      )
      .for("update");
    if (!locked) throw new RoundError("NOT_FOUND");
    if (locked.report) return { report: locked.report, replayed: true };
    const { scenario } = await ownedAttempt(tx, userId, input.attemptId);
    const [session] = await tx
      .select()
      .from(interviewSessions)
      .where(eq(interviewSessions.id, locked.sessionId))
      .limit(1);
    if (!session || session.status !== "active")
      throw new RoundError("CONFLICT");
    const turns = await sessionTurns(tx, session.id);
    const memberTurns = turns.filter((turn) => turn.role === "user");
    if (!memberTurns.length) throw new RoundError("CONFLICT");
    let report: Record<string, unknown>;
    let dimensions: Record<string, RubricCriterionResult>;
    if (scenario.mode === "review") {
      if (!locked.findings) throw new RoundError("CONFLICT");
      const parsed = reviewGrade.safeParse(input.grade);
      if (!parsed.success) throw new RoundError("BAD_REQUEST");
      const text = findingsText(locked.findings);
      if (!memberTurns.some((turn) => turn.content === text))
        throw new RoundError("CONFLICT");
      const pairing = pairFindings(
        locked.findings.findings,
        scenario.answerKey.defects,
      );
      const want = pairing.pairs
        .map((p) => `${p.defectId}:${p.findingId}`)
        .sort();
      const got = parsed.data.pairs
        .map((p) => `${p.defectId}:${p.findingId}`)
        .sort();
      if (JSON.stringify(want) !== JSON.stringify(got))
        throw new RoundError("BAD_REQUEST");
      const verified = verifiedRoundDimensions(parsed.data.dimensions, text);
      dimensions = withTurns(verified, turns);
      report = {
        mode: "review",
        pairs: parsed.data.pairs,
        caught: parsed.data.pairs
          .filter((pair) => pair.explanationCorrect)
          .map((pair) => pair.defectId),
        missed: pairing.missed,
        falseAlarms: pairing.falseAlarms,
        dimensions,
      };
    } else {
      const parsed = directGrade.safeParse(input.grade);
      if (!parsed.success) throw new RoundError("BAD_REQUEST");
      const text = memberTurns.map((turn) => turn.content).join("\n");
      dimensions = withTurns(
        verifiedRoundDimensions(parsed.data.dimensions, text),
        turns,
      );
      report = {
        mode: "direct_verify",
        phases: (scenario.script ?? []).length,
        dimensions,
      };
    }
    report.promptVersion = input.promptVersion;
    await tx
      .update(scenarioAttempts)
      .set({ report, gradedAt: now })
      .where(eq(scenarioAttempts.id, locked.id));
    await recordRubricScores(tx, {
      session,
      rubricVersion: RUBRIC_VERSION,
      dimensions,
    });
    await tx
      .update(interviewSessions)
      .set({ status: "completed", endedAt: now })
      .where(eq(interviewSessions.id, session.id));
    return { report, replayed: false };
  });
}

// ── Member reads and export (R.12) ─────────────────────────────────────────

/** The member's rounds, newest first: readable on every plan. */
export async function myRounds(db: Database, userId: string, locale: Locale) {
  const rows = await db
    .select({ attempt: scenarioAttempts, scenario: scenarios })
    .from(scenarioAttempts)
    .innerJoin(scenarios, eq(scenarios.id, scenarioAttempts.scenarioId))
    .where(eq(scenarioAttempts.userId, userId))
    .orderBy(desc(scenarioAttempts.createdAt))
    .limit(100);
  return rows.map(({ attempt, scenario }) => ({
    attemptId: attempt.id,
    slug: scenario.slug,
    title: copyFor(scenario.copies, locale).title,
    mode: scenario.mode,
    createdAt: attempt.createdAt.toISOString(),
    graded: Boolean(attempt.gradedAt),
  }));
}

export async function exportRounds(db: Database | Tx, userId: string) {
  const rows = await db
    .select({
      id: scenarioAttempts.id,
      scenario: scenarios.slug,
      findings: scenarioAttempts.findings,
      findingsAt: scenarioAttempts.findingsAt,
      report: scenarioAttempts.report,
      gradedAt: scenarioAttempts.gradedAt,
      createdAt: scenarioAttempts.createdAt,
    })
    .from(scenarioAttempts)
    .innerJoin(scenarios, eq(scenarios.id, scenarioAttempts.scenarioId))
    .where(eq(scenarioAttempts.userId, userId))
    .orderBy(desc(scenarioAttempts.createdAt));
  return { aiRounds: rows };
}

export type { DirectGrade, ReviewGrade, AttemptRow };
