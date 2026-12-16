import "server-only";

import { and, asc, desc, eq, gt, inArray, ne, sql } from "drizzle-orm";

import { DRILL_DAILY_CAP } from "@/lib/prepkit/access";
import {
  DRILL_MINUTES,
  type DrillGrade,
  TOPIC_DRILL_BATCH,
  TOPIC_DRILL_MODE,
  dueQueue,
  effectiveDueDay,
  gradeCriterion,
  isDrillDimension,
  nextDrillSchedule,
  utcDay,
} from "@/lib/prepkit/drills";
import {
  type InterviewSettings,
  type InterviewTranscriptTurn,
  type RubricCriterionResult,
  redactInterviewText,
  validateDimensionEvidence,
} from "@/lib/prepkit/interview";
import {
  originalQuestionMode,
  questionModeForTopic,
} from "@/lib/prepkit/question-modes";
import { type QuestionPlan, questionPlan } from "@/lib/prepkit/question-plan";
import {
  AI_ENGINEERING_DIMENSIONS,
  RUBRIC_VERSION,
  type RubricRef,
} from "@/lib/prepkit/rubric";
import type { db as defaultDb } from "@/server/db/client";
import {
  drillAttempts,
  drills,
  interviewSessions,
  interviewTurns,
  jobs,
  memberPreferences,
  originalQuestions,
} from "@/server/db/schema";

import { createInterview } from "./interview";
import { recordRubricScores } from "./rubric-scores";

/**
 * The weakness loop (prompt 67, Phase 2). Drills are made from accepted
 * reports with no model call; a drill answer is one accepted member message
 * through the practice ledger, graded in the browser and checked here. Every
 * function takes the member id from the verified session and rechecks
 * ownership; a foreign or missing drill answers NOT_FOUND.
 */
type Database = typeof defaultDb;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type DrillRow = typeof drills.$inferSelect;
export type DrillAttemptRow = typeof drillAttempts.$inferSelect;

export class DrillError extends Error {
  constructor(readonly code: "BAD_REQUEST" | "NOT_FOUND" | "CONFLICT") {
    super(code);
    this.name = "DrillError";
  }
}

const TEXT_MAX = 2000;
/** For a question that names no rubric dimension (written before A.3). */
const TOPIC_DRILL_DIMENSION = "correctness";
function clip(value: string): string {
  const text = redactInterviewText(value).trim();
  return text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX - 1)}…` : text;
}

async function lockMember(tx: Tx, userId: string) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`drills:${userId}`}, 0))`,
  );
}
async function ownedDrill(db: Tx | Database, userId: string, id: string) {
  const [row] = await db
    .select()
    .from(drills)
    .where(and(eq(drills.id, id), eq(drills.userId, userId)))
    .limit(1);
  if (!row) throw new DrillError("NOT_FOUND");
  return row;
}

/** The nearest job interview after today, which pulls due days forward. */
export async function nearestInterviewDay(
  db: Tx | Database,
  userId: string,
  today: string,
): Promise<string | null> {
  const [row] = await db
    .select({ day: sql<string | null>`min(${jobs.interviewDate})` })
    .from(jobs)
    .where(and(eq(jobs.userId, userId), gt(jobs.interviewDate, today)));
  return row?.day ?? null;
}

async function dailyCap(db: Tx | Database, userId: string): Promise<number> {
  const [row] = await db
    .select({ cap: memberPreferences.drillDailyCap })
    .from(memberPreferences)
    .where(eq(memberPreferences.userId, userId))
    .limit(1);
  return row?.cap ?? DRILL_DAILY_CAP.default;
}

// ── Reads ──────────────────────────────────────────────────────────────────

export type DrillSummary = {
  id: string;
  origin: DrillRow["origin"];
  dimension: string;
  mode: DrillRow["mode"];
  questionText: string;
  topicId: string | null;
  state: DrillRow["state"];
  /** The effective due day, or null for a retired drill. */
  dueDay: string | null;
  lastScore: number | null;
  sourceScore: number | null;
  attempts: number;
  createdAt: string;
};

function summary(
  row: DrillRow,
  today: string,
  interviewDay: string | null,
): DrillSummary {
  return {
    id: row.id,
    origin: row.origin,
    dimension: row.dimension,
    mode: row.mode,
    questionText: row.questionText,
    topicId: row.topicId,
    state: row.state,
    dueDay:
      row.state === "open"
        ? effectiveDueDay(row.dueDay, today, interviewDay)
        : null,
    lastScore: row.lastScore,
    sourceScore: row.sourceScore,
    attempts: row.attempts,
    createdAt: row.createdAt.toISOString(),
  };
}

const DRILL_LIST_LIMIT = 500;

/** When the member last finished a full practice interview (W.8). */
async function lastFullInterview(db: Tx | Database, userId: string) {
  const [row] = await db
    .select({ at: sql<Date | null>`max(${interviewSessions.endedAt})` })
    .from(interviewSessions)
    .where(
      and(
        eq(interviewSessions.userId, userId),
        eq(interviewSessions.status, "completed"),
        inArray(interviewSessions.kind, ["mock", "job"]),
      ),
    );
  return row?.at ? new Date(row.at).toISOString() : null;
}

/** Drills attempted today: not due again until tomorrow. */
async function attemptedToday(db: Tx | Database, userId: string, now: Date) {
  const rows = await db
    .select({ drillId: drillAttempts.drillId })
    .from(drillAttempts)
    .where(
      and(
        eq(drillAttempts.userId, userId),
        ne(drillAttempts.status, "pending"),
        sql`${drillAttempts.gradedAt} >= ${`${utcDay(now)}T00:00:00Z`}::timestamptz`,
      ),
    );
  return new Set(rows.map((row) => row.drillId));
}

/**
 * Everything the drills page shows. Every member sees every drill they have
 * (their own data); the ordered queue beyond the first drill, the schedule
 * and topic drills are Pro. Counts are real for everyone.
 */
export async function drillOverview(
  db: Database,
  userId: string,
  now = new Date(),
) {
  const today = utcDay(now);
  const [rows, interviewDay, cap, done, lastFull] = await Promise.all([
    db
      .select()
      .from(drills)
      .where(eq(drills.userId, userId))
      .orderBy(desc(drills.createdAt))
      .limit(DRILL_LIST_LIMIT),
    nearestInterviewDay(db, userId, today),
    dailyCap(db, userId),
    attemptedToday(db, userId, now),
    lastFullInterview(db, userId),
  ]);
  const items = rows.map((row) => ({
    ...summary(row, today, interviewDay),
    attemptedToday: done.has(row.id),
  }));
  const open = items.filter((item) => item.state === "open");
  const allDue = dueQueue(
    open.map((item) => ({ ...item, dueDay: item.dueDay ?? today })),
    today,
    null,
    Number.POSITIVE_INFINITY,
  );
  const queue = allDue.slice(0, cap);
  const upcoming = open
    .filter((item) => item.dueDay !== null && item.dueDay > today)
    .sort((a, b) => (a.dueDay ?? "").localeCompare(b.dueDay ?? ""))
    .slice(0, 50);
  return {
    today,
    interviewDay,
    cap,
    /** Due today after the cap, the number the dashboard shows. */
    dueCount: queue.length,
    /** Due today beyond the cap, so the member knows the cap applies. */
    overCap: allDue.length - queue.length,
    queue,
    upcoming,
    all: items,
    openCount: open.length,
    /** ISO time of the last full practice interview, for the weekly check. */
    lastFullInterview: lastFull,
  };
}

/**
 * Prompt 67 M.1 (3): the foot of a report, with how many drills are ready.
 */
export async function reportFoot(
  db: Database,
  userId: string,
  now = new Date(),
) {
  const overview = await drillOverview(db, userId, now);
  return {
    ready: overview.openCount,
    firstDrillId:
      overview.queue[0]?.id ??
      overview.all.find((item) => item.state === "open")?.id ??
      null,
  };
}

/** The dashboard "due today" block (W.6). */
export async function dueTodaySummary(
  db: Database,
  userId: string,
  now = new Date(),
) {
  const overview = await drillOverview(db, userId, now);
  return {
    due: overview.dueCount,
    minutes: overview.dueCount * DRILL_MINUTES,
    open: overview.openCount,
  };
}

export type DrillAttemptView = {
  id: string;
  status: DrillAttemptRow["status"];
  answer: string | null;
  score: number | null;
  previousScore: number | null;
  evidence: string[];
  tips: string[];
  feedback: string | null;
  gradedAt: string | null;
};
function attemptView(row: DrillAttemptRow): DrillAttemptView {
  return {
    id: row.id,
    status: row.status,
    answer: row.answer,
    score: row.score,
    previousScore: row.previousScore,
    evidence: row.evidence.map((item) => item.excerpt),
    tips: row.tips,
    feedback: row.feedback,
    gradedAt: row.gradedAt?.toISOString() ?? null,
  };
}

/** One drill with its attempts and any attempt still in progress. */
export async function readDrill(
  db: Database,
  userId: string,
  drillId: string,
  now = new Date(),
) {
  const row = await ownedDrill(db, userId, drillId);
  const today = utcDay(now);
  const [attempts, interviewDay] = await Promise.all([
    db
      .select()
      .from(drillAttempts)
      .where(
        and(
          eq(drillAttempts.drillId, row.id),
          eq(drillAttempts.userId, userId),
        ),
      )
      .orderBy(desc(drillAttempts.createdAt)),
    nearestInterviewDay(db, userId, today),
  ]);
  const pendingRow = attempts.find((item) => item.status === "pending");
  let pending: {
    sessionId: string;
    answer: string | null;
    sessionActive: boolean;
  } | null = null;
  if (pendingRow) {
    const [session] = await db
      .select({ status: interviewSessions.status })
      .from(interviewSessions)
      .where(eq(interviewSessions.id, pendingRow.sessionId))
      .limit(1);
    const [answer] = await db
      .select({ content: interviewTurns.content })
      .from(interviewTurns)
      .where(
        and(
          eq(interviewTurns.sessionId, pendingRow.sessionId),
          eq(interviewTurns.role, "user"),
        ),
      )
      .orderBy(asc(interviewTurns.sequence))
      .limit(1);
    pending = {
      sessionId: pendingRow.sessionId,
      answer: answer?.content ?? null,
      sessionActive: session?.status === "active",
    };
  }
  return {
    drill: {
      ...summary(row, today, interviewDay),
      language: row.language,
      weakExcerpt: row.weakExcerpt,
      tips: row.tips,
    },
    attempts: attempts
      .filter((item) => item.status !== "pending")
      .map(attemptView),
    pending,
    canStart: row.state === "open",
  };
}

// ── Start, submit (W.5) ────────────────────────────────────────────────────

function drillPlan(row: DrillRow): QuestionPlan {
  const [kind, id] = (row.questionRef ?? "generated").split(":");
  const sourceKind =
    kind === "catalog" || kind === "original" ? kind : "generated";
  return questionPlan.parse({
    version: 1,
    items: [
      {
        id: "q1",
        text: row.questionText,
        followUps: [],
        dimension: row.dimension,
        source: {
          kind: sourceKind,
          id: sourceKind === "generated" ? null : (id ?? null),
          topicId: row.topicId,
        },
      },
    ],
  });
}
function drillRubric(row: DrillRow): RubricRef {
  return {
    version: RUBRIC_VERSION,
    extensions: (AI_ENGINEERING_DIMENSIONS as readonly string[]).includes(
      row.dimension,
    )
      ? ["ai_engineering"]
      : [],
    job: [],
  };
}

/**
 * Open a drill session, or return the one already in progress for this
 * drill.
 */
export async function startDrill(
  db: Database,
  userId: string,
  input: { drillId: string; requestId: string; model: string },
) {
  return db.transaction(async (tx) => {
    await lockMember(tx, userId);
    const row = await ownedDrill(tx, userId, input.drillId);
    const [pending] = await tx
      .select({
        id: drillAttempts.id,
        sessionId: drillAttempts.sessionId,
        status: interviewSessions.status,
      })
      .from(drillAttempts)
      .innerJoin(
        interviewSessions,
        eq(interviewSessions.id, drillAttempts.sessionId),
      )
      .where(
        and(
          eq(drillAttempts.drillId, row.id),
          eq(drillAttempts.userId, userId),
          eq(drillAttempts.status, "pending"),
        ),
      )
      .orderBy(desc(drillAttempts.createdAt))
      .limit(1);
    if (pending?.status === "active")
      return { sessionId: pending.sessionId, attemptId: pending.id };
    if (row.state !== "open") throw new DrillError("CONFLICT");
    const created = await createInterview(
      userId,
      {
        requestId: input.requestId,
        mode: row.mode,
        persona: "neutral",
        language: row.language,
        companyId: null,
        provider: "openrouter",
        model: input.model,
      },
      tx as unknown as Database,
      {
        kind: "drill",
        parentSessionId: row.sourceSessionId,
        plan: drillPlan(row),
        rubric: drillRubric(row),
      },
    );
    const sessionId = created.session.id;
    await tx
      .insert(drillAttempts)
      .values({
        drillId: row.id,
        userId,
        sessionId,
        idempotencyKey: input.requestId,
      })
      .onConflictDoNothing();
    const [attempt] = await tx
      .select({ id: drillAttempts.id, drillId: drillAttempts.drillId })
      .from(drillAttempts)
      .where(eq(drillAttempts.sessionId, sessionId))
      .limit(1);
    if (!attempt || attempt.drillId !== row.id)
      throw new DrillError("CONFLICT");
    return { sessionId, attemptId: attempt.id };
  });
}

const sameGrade = (row: DrillAttemptRow, grade: RubricCriterionResult) =>
  row.status === grade.status &&
  row.score === grade.score &&
  JSON.stringify(row.evidence.map((item) => item.excerpt)) ===
    JSON.stringify(grade.evidence.map((item) => item.excerpt));

/**
 * Accept the browser's grade of a drill answer. The answer is the session's
 * accepted member message; every quote must be an exact substring of it, or
 * the grade becomes not assessed. Writes rubric history, moves the drill
 * along its schedule and closes the session. A retry with the same grade
 * returns the stored result.
 */
export async function submitDrill(
  db: Database,
  userId: string,
  input: { sessionId: string; grade: DrillGrade; promptVersion: string },
  now = new Date(),
) {
  return db.transaction(async (tx) => {
    await lockMember(tx, userId);
    const [attempt] = await tx
      .select()
      .from(drillAttempts)
      .where(
        and(
          eq(drillAttempts.sessionId, input.sessionId),
          eq(drillAttempts.userId, userId),
        ),
      )
      .limit(1);
    if (!attempt) throw new DrillError("NOT_FOUND");
    const [session] = await tx
      .select()
      .from(interviewSessions)
      .where(
        and(
          eq(interviewSessions.id, input.sessionId),
          eq(interviewSessions.userId, userId),
          eq(interviewSessions.kind, "drill"),
        ),
      )
      .limit(1);
    if (!session) throw new DrillError("NOT_FOUND");
    const turns = await tx
      .select({
        id: interviewTurns.id,
        role: interviewTurns.role,
        content: interviewTurns.content,
      })
      .from(interviewTurns)
      .where(eq(interviewTurns.sessionId, session.id))
      .orderBy(asc(interviewTurns.sequence));
    const answer = turns.find((turn) => turn.role === "user");
    if (!answer) throw new DrillError("CONFLICT");
    const [row] = await tx
      .select()
      .from(drills)
      .where(and(eq(drills.id, attempt.drillId), eq(drills.userId, userId)))
      .for("update");
    if (!row) throw new DrillError("NOT_FOUND");
    let criterion: RubricCriterionResult;
    try {
      criterion = validateDimensionEvidence(
        { [row.dimension]: gradeCriterion(input.grade, answer.id) },
        turns as InterviewTranscriptTurn[],
        [row.dimension],
      )[row.dimension] as RubricCriterionResult;
    } catch {
      throw new DrillError("BAD_REQUEST");
    }
    if (attempt.status !== "pending") {
      if (!sameGrade(attempt, criterion)) throw new DrillError("CONFLICT");
      return { attempt: attemptView(attempt), drill: row };
    }
    if (session.status !== "active") throw new DrillError("CONFLICT");
    const today = utcDay(now);
    const schedule = nextDrillSchedule(
      { step: row.step },
      criterion.status === "assessed"
        ? { status: "assessed", score: criterion.score }
        : { status: "not_assessed" },
      today,
      await nearestInterviewDay(tx, userId, today),
    );
    const [saved] = await tx
      .update(drillAttempts)
      .set({
        status: criterion.status,
        answer: answer.content,
        score: criterion.score,
        evidence: criterion.evidence,
        tips: criterion.tips,
        feedback: input.grade.feedback,
        previousScore: row.lastScore ?? row.sourceScore,
        promptVersion: input.promptVersion,
        gradedAt: now,
      })
      .where(eq(drillAttempts.id, attempt.id))
      .returning();
    await recordRubricScores(tx, {
      session,
      rubricVersion: RUBRIC_VERSION,
      dimensions: { [row.dimension]: criterion },
    });
    const [drill] = await tx
      .update(drills)
      .set({
        step: schedule.step,
        dueDay: schedule.dueDay,
        state: schedule.state,
        lastStatus: criterion.status,
        lastScore: criterion.score ?? row.lastScore,
        attempts: row.attempts + 1,
        updatedAt: now,
        retiredAt: schedule.state === "retired" ? now : null,
      })
      .where(eq(drills.id, row.id))
      .returning();
    await tx
      .update(interviewSessions)
      .set({ status: "completed", endedAt: now })
      .where(eq(interviewSessions.id, session.id));
    if (!saved || !drill) throw new DrillError("CONFLICT");
    return { attempt: attemptView(saved), drill };
  });
}

// ── Delete, export ─────────────────────────────────────────────────────────

/**
 * Delete a drill with its attempts, their sessions and the rubric history
 * those sessions wrote. Works on every plan.
 */
export async function deleteDrill(
  db: Database,
  userId: string,
  drillId: string,
) {
  return db.transaction(async (tx) => {
    await lockMember(tx, userId);
    const row = await ownedDrill(tx, userId, drillId);
    const sessions = tx
      .select({ id: drillAttempts.sessionId })
      .from(drillAttempts)
      .where(eq(drillAttempts.drillId, row.id));
    await tx
      .delete(interviewSessions)
      .where(
        and(
          eq(interviewSessions.userId, userId),
          inArray(interviewSessions.id, sessions),
        ),
      );
    await tx.delete(drills).where(eq(drills.id, row.id));
    return { deleted: true as const };
  });
}

/** Every drill and attempt the member has, for the account export. */
export async function exportDrills(db: Database | Tx, userId: string) {
  const [drillRows, attemptRows] = await Promise.all([
    db
      .select()
      .from(drills)
      .where(eq(drills.userId, userId))
      .orderBy(desc(drills.createdAt)),
    db
      .select()
      .from(drillAttempts)
      .where(eq(drillAttempts.userId, userId))
      .orderBy(desc(drillAttempts.createdAt)),
  ]);
  return {
    drills: drillRows.map(({ userId: _user, ...row }) => row),
    drillAttempts: attemptRows.map(({ userId: _user, ...row }) => row),
  };
}

// ── Topic drills from the AI-engineering bank (W.9, Pro) ───────────────────

/** AI-engineering topics with how many approved questions each has. */
export async function topicDrillTopics(db: Database) {
  const rows = await db
    .select({
      topicId: originalQuestions.topicId,
      kind: originalQuestions.kind,
    })
    .from(originalQuestions)
    .where(eq(originalQuestions.status, "approved"));
  const counts = new Map<string, number>();
  for (const row of rows)
    if (
      questionModeForTopic(row.topicId) === TOPIC_DRILL_MODE &&
      originalQuestionMode(row.kind, row.topicId) === TOPIC_DRILL_MODE
    )
      counts.set(row.topicId, (counts.get(row.topicId) ?? 0) + 1);
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([topicId, questions]) => ({ topicId, questions }));
}

/**
 * Add up to five drills from approved questions in one AI-engineering topic
 * that the member has no drill for yet. A topic drill grades the question's
 * main rubric dimension, or correctness for a question that names none.
 */
export async function addTopicDrills(
  db: Database,
  userId: string,
  input: { topicId: string; language: InterviewSettings["language"] },
  now = new Date(),
) {
  if (questionModeForTopic(input.topicId) !== TOPIC_DRILL_MODE)
    throw new DrillError("BAD_REQUEST");
  return db.transaction(async (tx) => {
    await lockMember(tx, userId);
    const questions = await tx
      .select({
        id: originalQuestions.id,
        kind: originalQuestions.kind,
        topicId: originalQuestions.topicId,
        copies: originalQuestions.copies,
        rubricDimensions: originalQuestions.rubricDimensions,
      })
      .from(originalQuestions)
      .where(
        and(
          eq(originalQuestions.status, "approved"),
          eq(originalQuestions.topicId, input.topicId),
        ),
      )
      .orderBy(asc(originalQuestions.slug));
    const existing = new Set(
      (
        await tx
          .select({ ref: drills.questionRef, dimension: drills.dimension })
          .from(drills)
          .where(and(eq(drills.userId, userId), eq(drills.origin, "topic")))
      ).map((row) => `${row.ref}|${row.dimension}`),
    );
    const today = utcDay(now);
    const rows = questions
      .filter(
        (question) =>
          originalQuestionMode(question.kind, question.topicId) ===
          TOPIC_DRILL_MODE,
      )
      .flatMap((question) => {
        const copy = question.copies[input.language] ?? question.copies.en;
        const dimension =
          question.rubricDimensions?.find(isDrillDimension) ??
          TOPIC_DRILL_DIMENSION;
        const ref = `original:${question.id}`;
        if (!copy || existing.has(`${ref}|${dimension}`)) return [];
        return [
          {
            userId,
            origin: "topic" as const,
            sourceSessionId: null,
            dimension,
            mode: TOPIC_DRILL_MODE as InterviewSettings["mode"],
            language: question.copies[input.language]
              ? input.language
              : ("en" as const),
            questionRef: ref,
            topicId: question.topicId,
            questionText: clip(copy.prompt),
            weakExcerpt: null,
            sourceScore: null,
            tips: [],
            dueDay: today,
          },
        ];
      })
      .slice(0, TOPIC_DRILL_BATCH);
    if (!rows.length) return { added: 0 };
    const made = await tx
      .insert(drills)
      .values(rows)
      .onConflictDoNothing()
      .returning({ id: drills.id });
    return { added: made.length };
  });
}
