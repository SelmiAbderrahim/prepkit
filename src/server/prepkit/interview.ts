import "server-only";

import { createHash } from "node:crypto";
import { isFeatureOn } from "@/lib/prepkit/features";
import {
  ANTI_REPEAT_WINDOW,
  type InterviewSessionKind,
  type InterviewTranscriptTurn,
  MAX_INTERVIEW_TURNS,
  interviewCreate,
  interviewText,
  questionFingerprintText,
  redactInterviewText,
  validateInterviewEvidence,
} from "@/lib/prepkit/interview";
import {
  INTERVIEWER_PROMPT_VERSION,
  interviewSystemPrompt,
} from "@/lib/prepkit/prompts/interviewer";
import {
  originalQuestionMode,
  questionModeForTopic,
} from "@/lib/prepkit/question-modes";
import {
  type QuestionPlan,
  questionPlan,
  restatesPlannedQuestion,
} from "@/lib/prepkit/question-plan";
import {
  AI_ENGINEERING_DIMENSIONS,
  CORE_RUBRIC,
  RUBRIC_VERSION,
  type RubricRef,
  rubricRef,
} from "@/lib/prepkit/rubric";
import { db as defaultDb } from "@/server/db/client";
import {
  companies,
  interviewAttempts,
  interviewReports,
  interviewSessions,
  interviewTurns,
  originalQuestions,
  questions,
} from "@/server/db/schema";
import { and, asc, desc, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";
import type { z } from "zod";
import { createDrillsForReport } from "./drill-reports";
import { eligibleInterviewModels } from "./interview-providers";
import { recordRubricScores, reportDimensions } from "./rubric-scores";

type Database = typeof defaultDb;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
export class InterviewError extends Error {
  constructor(
    readonly code:
      | "NOT_FOUND"
      | "CONFLICT"
      | "BAD_REQUEST"
      | "SERVICE_UNAVAILABLE",
    readonly key:
      | "interviewValidation"
      | "interviewConflict"
      | "interviewNotFound"
      | "interviewProviderUnavailable",
  ) {
    super(key);
  }
}
const invalid = () => new InterviewError("BAD_REQUEST", "interviewValidation");
const conflict = () => new InterviewError("CONFLICT", "interviewConflict");
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");

// T4/T5: every workflow write serializes per authenticated member.
// DB transactions own state.
async function lock(tx: Tx, userId: string) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`practice:${userId}`}, 0))`,
  );
}
async function owned(tx: Tx | Database, userId: string, id: string) {
  const [row] = await tx
    .select()
    .from(interviewSessions)
    .where(
      and(eq(interviewSessions.id, id), eq(interviewSessions.userId, userId)),
    )
    .limit(1);
  if (!row) throw new InterviewError("NOT_FOUND", "interviewNotFound");
  return row;
}
async function turns(
  tx: Tx | Database,
  id: string,
): Promise<InterviewTranscriptTurn[]> {
  return tx
    .select({
      id: interviewTurns.id,
      role: interviewTurns.role,
      content: interviewTurns.content,
    })
    .from(interviewTurns)
    .where(eq(interviewTurns.sessionId, id))
    .orderBy(asc(interviewTurns.sequence))
    .limit(MAX_INTERVIEW_TURNS);
}
/** Sessions in which an interviewer asks questions. */
const INTERVIEWER_KINDS: InterviewSessionKind[] = ["mock", "job"];
async function history(tx: Tx | Database, userId: string) {
  const rows = await tx
    .select({
      fingerprint: interviewTurns.askedQuestionFingerprint,
      question: interviewTurns.content,
    })
    .from(interviewTurns)
    .innerJoin(
      interviewSessions,
      eq(interviewTurns.sessionId, interviewSessions.id),
    )
    .where(
      and(
        eq(interviewSessions.userId, userId),
        eq(interviewTurns.role, "assistant"),
        // Prompt 67: a drill's feedback and a simulated assistant's output
        // are not interviewer questions and never count as asked.
        inArray(interviewSessions.kind, INTERVIEWER_KINDS),
      ),
    )
    .orderBy(desc(interviewTurns.createdAt), desc(interviewTurns.id))
    .limit(ANTI_REPEAT_WINDOW);
  return rows.map((row) => ({ ...row, fingerprint: row.fingerprint ?? "" }));
}
async function policy(tx: Tx | Database, companyId: string | null) {
  if (!companyId) return null;
  const [company] = await tx
    .select({
      allowsAI: companies.allowsAI,
      notes: companies.aiPolicyNotes,
      sourceUrl: companies.policySourceUrl,
      sourcePublishedAt: companies.sourcePublishedAt,
      verifiedAt: companies.verifiedAt,
      verificationStatus: companies.verificationStatus,
      policyStaleDays: companies.policyStaleDays,
      rounds: companies.interviewProcess,
    })
    .from(companies)
    .where(and(eq(companies.id, companyId), eq(companies.status, "approved")))
    .limit(1);
  if (!company) return { allowsAI: "unknown", stale: true };
  const stale =
    company.verificationStatus === "unverified" ||
    company.verifiedAt.getTime() + company.policyStaleDays * 86400000 <=
      Date.now();
  return {
    ...company,
    stale,
    disclosureKey: "prepkit.companies.policy.confirmWithRecruiter",
  };
}
async function context(tx: Tx | Database, userId: string, id: string) {
  const session = await owned(tx, userId, id);
  const transcript = await turns(tx, id);
  const recentQuestions = await history(tx, userId);
  const companyPolicy = await policy(tx, session.companyId);
  return {
    session,
    transcript,
    recentQuestions,
    companyPolicy,
    system: interviewSystemPrompt(
      session,
      recentQuestions,
      companyPolicy,
      session.questionPlan,
    ),
    disclosureKey: "prepkit.companies.policy.confirmWithRecruiter",
  };
}

/** What the server, never the caller, decides about a new session. */
export type SessionExtras = {
  kind?: InterviewSessionKind;
  plan?: QuestionPlan | null;
  rubric?: RubricRef | null;
  parentSessionId?: string | null;
  /** A job round; the caller has checked the job belongs to the member. */
  jobId?: string | null;
};

/** Cut without splitting a surrogate pair; catalog bodies can be long. */
function clip(text: string, max: number): string {
  return [...text.trim()].slice(0, max).join("");
}

/**
 * The plan for one chosen question (prompt 67): its own text reaches the
 * interviewer, so "Practice this" no longer depends on the member's opening
 * message. A catalog or original question must be approved and its registry
 * mode must be the session mode; anything else fails closed.
 */
async function chosenQuestionPlan(
  tx: Tx,
  input: z.infer<typeof interviewCreate>,
): Promise<QuestionPlan | null> {
  if (input.questionId && input.originalQuestionId) throw invalid();
  if (input.questionId) {
    const [question] = await tx
      .select({
        topicId: questions.topicId,
        title: questions.title,
        body: questions.body,
      })
      .from(questions)
      .where(
        and(
          eq(questions.id, input.questionId),
          eq(questions.status, "approved"),
        ),
      )
      .limit(1);
    if (!question || questionModeForTopic(question.topicId) !== input.mode)
      throw invalid();
    const text = question.body
      ? `${question.title}\n\n${question.body}`
      : question.title;
    return planOf({
      text,
      followUps: [],
      source: {
        kind: "catalog",
        id: input.questionId,
        topicId: question.topicId,
      },
    });
  }
  if (input.originalQuestionId) {
    const [question] = await tx
      .select({
        topicId: originalQuestions.topicId,
        kind: originalQuestions.kind,
        copies: originalQuestions.copies,
        rubricDimensions: originalQuestions.rubricDimensions,
      })
      .from(originalQuestions)
      .where(
        and(
          eq(originalQuestions.id, input.originalQuestionId),
          eq(originalQuestions.status, "approved"),
        ),
      )
      .limit(1);
    const copy = question?.copies[input.language] ?? question?.copies.en;
    if (
      !question ||
      !copy ||
      originalQuestionMode(question.kind, question.topicId) !== input.mode
    )
      throw invalid();
    return planOf({
      text: copy.prompt,
      followUps: copy.followUps,
      // Prompt 67 A.3: the question's main rubric dimension, when it names one.
      dimension: question.rubricDimensions?.[0] ?? null,
      source: {
        kind: "original",
        id: input.originalQuestionId,
        topicId: question.topicId,
      },
    });
  }
  return null;
}
/**
 * Prompt 67 A.7: a session opened on a PrepKit original AI-engineering
 * question (genai mode, or a main dimension from the AI-engineering set) is
 * graded with the AI-engineering extension. Every other session keeps the
 * core rubric.
 */
function questionRubric(
  input: z.infer<typeof interviewCreate>,
  chosen: QuestionPlan | null,
): RubricRef | null {
  const item = chosen?.items[0];
  if (!item || item.source.kind !== "original") return null;
  const aiDimension = (AI_ENGINEERING_DIMENSIONS as readonly string[]).includes(
    item.dimension ?? "",
  );
  return input.mode === "genai" || aiDimension
    ? { version: RUBRIC_VERSION, extensions: ["ai_engineering"], job: [] }
    : null;
}

function planOf(item: {
  text: string;
  followUps: string[];
  dimension?: string | null;
  source: QuestionPlan["items"][number]["source"];
}): QuestionPlan {
  return questionPlan.parse({
    version: 1,
    items: [
      {
        id: "q1",
        // Question text is reviewed content, but the plan schema refuses
        // anything that looks like a credential, so redact first.
        text: clip(redactInterviewText(item.text), 2000),
        followUps: item.followUps
          .slice(0, 3)
          .map((text) => clip(redactInterviewText(text), 400)),
        dimension: item.dimension ?? null,
        source: item.source,
      },
    ],
  });
}

/**
 * Create one practice session. `extras` come from other server code (a job
 * round, a drill, a scenario), which has already checked ownership;
 * the router passes none.
 */
export async function createInterview(
  userId: string,
  raw: z.infer<typeof interviewCreate>,
  db: Database = defaultDb,
  extras: SessionExtras = {},
) {
  const parsed = interviewCreate.safeParse(raw);
  if (!parsed.success) throw invalid();
  const input = parsed.data;
  const plan = extras.plan ? questionPlan.parse(extras.plan) : null;
  const rubric = extras.rubric ? rubricRef.parse(extras.rubric) : null;
  const requestHash = hash(
    JSON.stringify(
      Object.keys(extras).length ? { input, ...extras, plan, rubric } : input,
    ),
  );
  // P2.4: read the shared eligible catalog before taking the member lock, so
  // a slow provider metadata fetch never holds it. An outage only matters for
  // a new session; an idempotent replay below still succeeds.
  const eligible = await eligibleInterviewModels().then(
    (catalog) => new Set(catalog.models.map((model) => model.id)),
    () => null,
  );
  return db.transaction(async (tx) => {
    await lock(tx, userId);
    const [existing] = await tx
      .select()
      .from(interviewSessions)
      .where(
        and(
          eq(interviewSessions.userId, userId),
          eq(interviewSessions.requestId, input.requestId),
        ),
      )
      .limit(1);
    if (existing) {
      if (existing.requestHash !== requestHash) throw conflict();
      return context(tx, userId, existing.id);
    }
    if (input.companyId) {
      const [company] = await tx
        .select({ id: companies.id })
        .from(companies)
        .where(
          and(
            eq(companies.id, input.companyId),
            eq(companies.status, "approved"),
          ),
        )
        .limit(1);
      if (!company) throw invalid();
    }
    if (extras.parentSessionId) await owned(tx, userId, extras.parentSessionId);
    const chosen = await chosenQuestionPlan(tx, input);
    if (!eligible)
      throw new InterviewError(
        "SERVICE_UNAVAILABLE",
        "interviewProviderUnavailable",
      );
    if (!eligible.has(input.model)) throw invalid();
    const [session] = await tx
      .insert(interviewSessions)
      .values({
        ...input,
        userId,
        requestHash,
        kind: extras.kind ?? "mock",
        parentSessionId: extras.parentSessionId ?? null,
        jobId: extras.jobId ?? null,
        questionPlan: plan ?? chosen,
        rubric: rubric ?? questionRubric(input, chosen),
        promptVersion: INTERVIEWER_PROMPT_VERSION,
      })
      .returning();
    if (!session) throw new Error("interviewProviderUnavailable");
    return context(tx, userId, session.id);
  });
}

export async function readInterview(
  userId: string,
  id: string,
  db: Database = defaultDb,
) {
  return db.transaction(async (tx) => {
    await lock(tx, userId);
    const result = await context(tx, userId, id);
    const [report] = await tx
      .select()
      .from(interviewReports)
      .where(eq(interviewReports.sessionId, result.session.id));
    const attempts = await tx
      .select()
      .from(interviewAttempts)
      .where(
        and(
          eq(interviewAttempts.sessionId, id),
          eq(interviewAttempts.status, "reserved"),
        ),
      )
      .limit(1);
    return {
      ...result,
      report: report ?? null,
      pendingAttempt: attempts[0] ?? null,
    };
  });
}

/**
 * Expire stale reservations, then say whether one is still open. A pending
 * attempt is a durable reservation, with at most one per member.
 */
async function hasPendingAttempt(tx: Tx, userId: string, now: Date) {
  const ids = tx
    .select({ id: interviewSessions.id })
    .from(interviewSessions)
    .where(eq(interviewSessions.userId, userId));
  await tx
    .update(interviewAttempts)
    .set({ status: "expired", content: "[expired]" })
    .where(
      and(
        inArray(interviewAttempts.sessionId, ids),
        eq(interviewAttempts.status, "reserved"),
        lte(interviewAttempts.expiresAt, now),
      ),
    );
  const [pending] = await tx
    .select({ id: interviewAttempts.id })
    .from(interviewAttempts)
    .where(
      and(
        inArray(interviewAttempts.sessionId, ids),
        eq(interviewAttempts.status, "reserved"),
      ),
    )
    .limit(1);
  return Boolean(pending);
}

export async function prepareInterview(
  userId: string,
  input: { sessionId: string; requestId: string; content: string },
  db: Database = defaultDb,
) {
  const parsed = interviewText.safeParse(input.content);
  if (!parsed.success) throw invalid();
  return db.transaction(async (tx) => {
    await lock(tx, userId);
    const session = await owned(tx, userId, input.sessionId);
    const now = new Date();
    const pending = await hasPendingAttempt(tx, userId, now);
    const [previous] = await tx
      .select()
      .from(interviewAttempts)
      .where(
        and(
          eq(interviewAttempts.sessionId, session.id),
          eq(interviewAttempts.requestId, input.requestId),
        ),
      );
    if (previous) {
      if (
        previous.content !== parsed.data ||
        !["reserved", "accepted"].includes(previous.status)
      )
        throw conflict();
      return { ...(await context(tx, userId, session.id)), attempt: previous };
    }
    if (
      session.status !== "active" ||
      pending ||
      (await turns(tx, session.id)).length >= MAX_INTERVIEW_TURNS
    )
      throw conflict();
    const expiresAt = new Date(now.getTime() + 300000);
    const [attempt] = await tx
      .insert(interviewAttempts)
      .values({
        sessionId: session.id,
        requestId: input.requestId,
        content: parsed.data,
        status: "reserved",
        createdAt: now,
        expiresAt,
      })
      .returning();
    if (!attempt) throw new Error("interviewProviderUnavailable");
    return { ...(await context(tx, userId, session.id)), attempt };
  });
}

export async function completeInterviewTurn(
  userId: string,
  input: { sessionId: string; requestId: string; content: string },
  db: Database = defaultDb,
) {
  const parsed = interviewText.safeParse(input.content);
  if (!parsed.success) throw invalid();
  return db.transaction(async (tx) => {
    await lock(tx, userId);
    const session = await owned(tx, userId, input.sessionId);
    const now = new Date();
    await hasPendingAttempt(tx, userId, now);
    const [attempt] = await tx
      .select()
      .from(interviewAttempts)
      .where(
        and(
          eq(interviewAttempts.sessionId, session.id),
          eq(interviewAttempts.requestId, input.requestId),
        ),
      );
    if (!attempt) throw conflict();
    if (attempt.status === "accepted") {
      const [reply] = await tx
        .select()
        .from(interviewTurns)
        .where(
          and(
            eq(interviewTurns.attemptId, attempt.id),
            eq(interviewTurns.role, "assistant"),
          ),
        );
      if (reply?.content !== parsed.data) throw conflict();
      return { accepted: true as const };
    }
    if (
      session.status !== "active" ||
      attempt.status !== "reserved" ||
      attempt.expiresAt <= now
    )
      throw conflict();
    const fingerprint = hash(questionFingerprintText(parsed.data));
    // Prompt 67: a reply that restates one of this session's planned
    // questions may repeat an earlier session on purpose (a re-run). Every
    // other interviewer reply is still checked against the last 40. Drill
    // and AI-round replies are not questions.
    if (
      INTERVIEWER_KINDS.includes(session.kind) &&
      !restatesPlannedQuestion(parsed.data, session.questionPlan) &&
      (await history(tx, userId)).some((row) => row.fingerprint === fingerprint)
    )
      throw conflict();
    const transcript = await turns(tx, session.id);
    if (transcript.length >= MAX_INTERVIEW_TURNS) throw conflict();
    // T4: a callback cannot write a different member's turn.
    await tx.insert(interviewTurns).values([
      {
        sessionId: session.id,
        attemptId: attempt.id,
        sequence: transcript.length,
        role: "user",
        content: attempt.content,
        createdAt: now,
      },
      {
        sessionId: session.id,
        attemptId: attempt.id,
        sequence: transcript.length + 1,
        role: "assistant",
        content: parsed.data,
        askedQuestionFingerprint: fingerprint,
        createdAt: now,
      },
    ]);
    await tx
      .update(interviewAttempts)
      .set({ status: "accepted", acceptedAt: now })
      .where(eq(interviewAttempts.id, attempt.id));
    return { accepted: true as const };
  });
}

export async function releaseInterviewTurn(
  userId: string,
  input: { sessionId: string; requestId: string },
  db: Database = defaultDb,
) {
  return db.transaction(async (tx) => {
    await lock(tx, userId);
    await owned(tx, userId, input.sessionId);
    await tx
      .update(interviewAttempts)
      .set({ status: "released", content: "[released]" })
      .where(
        and(
          eq(interviewAttempts.sessionId, input.sessionId),
          eq(interviewAttempts.requestId, input.requestId),
          eq(interviewAttempts.status, "reserved"),
        ),
      );
    await hasPendingAttempt(tx, userId, new Date());
    return { released: true as const };
  });
}

export async function finishInterview(
  userId: string,
  id: string,
  rawReport: unknown,
  db: Database = defaultDb,
) {
  return db.transaction(async (tx) => {
    await lock(tx, userId);
    const session = await owned(tx, userId, id);
    // Drills and AI-allowed rounds are graded by their own services.
    if (!INTERVIEWER_KINDS.includes(session.kind)) throw conflict();
    const transcript = await turns(tx, id);
    let report: ReturnType<typeof validateInterviewEvidence>;
    try {
      report = validateInterviewEvidence(
        rawReport,
        transcript,
        session.rubric ?? CORE_RUBRIC,
      );
    } catch {
      throw invalid();
    }
    const [previous] = await tx
      .select()
      .from(interviewReports)
      .where(eq(interviewReports.sessionId, id));
    if (previous) {
      if (JSON.stringify(previous.report) !== JSON.stringify(report)) {
        // jsonb changes object key order; compare canonical criterion content.
        if (
          hash(JSON.stringify(sortObject(previous.report))) !==
          hash(JSON.stringify(sortObject(report)))
        )
          throw conflict();
      }
      return previous;
    }
    if (session.status !== "active") throw conflict();
    const [pending] = await tx
      .select()
      .from(interviewAttempts)
      .where(
        and(
          eq(interviewAttempts.sessionId, id),
          eq(interviewAttempts.status, "reserved"),
          sql`${interviewAttempts.expiresAt} > now()`,
        ),
      )
      .limit(1);
    if (pending) throw conflict();
    const [saved] = await tx
      .insert(interviewReports)
      .values({ sessionId: id, report, rubricVersion: RUBRIC_VERSION })
      .returning();
    await recordRubricScores(tx, {
      session,
      rubricVersion: RUBRIC_VERSION,
      dimensions: reportDimensions(report),
    });
    // Prompt 67 W.3: each drillable dimension scored 2 or lower becomes a
    // drill, with no model call. Off with the weakness loop.
    if (isFeatureOn("weaknessLoop"))
      await createDrillsForReport(tx, {
        session,
        dimensions: reportDimensions(report),
        turns: transcript,
      });
    await tx
      .update(interviewSessions)
      .set({ status: "completed", endedAt: new Date() })
      .where(eq(interviewSessions.id, id));
    if (!saved) throw new Error("interviewProviderUnavailable");
    return saved;
  });
}
function sortObject(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortObject);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, sortObject(item)]),
    );
  return value;
}

export async function deleteInterview(
  userId: string,
  id: string,
  db: Database = defaultDb,
) {
  return db.transaction(async (tx) => {
    await lock(tx, userId);
    // T5: idempotent deletion reveals nothing about a foreign or missing id.
    await tx
      .delete(interviewSessions)
      .where(
        and(eq(interviewSessions.id, id), eq(interviewSessions.userId, userId)),
      );
    return { deleted: true as const };
  });
}

/**
 * Prompt 61 P2.3: the catalog questions in the member's newest
 * `ANTI_REPEAT_WINDOW` sessions that named one, newest first. Random question
 * skips them. Deleting a session removes it from this window, as it does
 * for the interviewer's own repeat check.
 */
export async function recentPracticeQuestionIds(
  userId: string,
  db: Database = defaultDb,
): Promise<string[]> {
  const rows = await db
    .select({ questionId: interviewSessions.questionId })
    .from(interviewSessions)
    .where(
      and(
        eq(interviewSessions.userId, userId),
        isNotNull(interviewSessions.questionId),
      ),
    )
    .orderBy(desc(interviewSessions.startedAt), desc(interviewSessions.id))
    .limit(ANTI_REPEAT_WINDOW);
  return rows.flatMap((row) => (row.questionId ? [row.questionId] : []));
}
