import "server-only";

import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { featureFlags } from "@/lib/prepkit/features";
import {
  INTERVIEW_MODES,
  type InterviewSettings,
  interviewModel,
} from "@/lib/prepkit/interview";
import {
  type BankQuestion,
  type BriefEdit,
  type GapPlan,
  JOB_ROUND_TYPES,
  type JobCreate,
  type JobQuestionSet,
  type JobRoundType,
  applyBriefEdit,
  briefForStorage,
  datedPlan,
  jobCreate,
  normalizeGapPlan,
  questionSetProblem,
  verifyBrief,
} from "@/lib/prepkit/jobs";
import type { GapCandidate } from "@/lib/prepkit/prompts/gap-plan";
import { originalQuestionMode } from "@/lib/prepkit/question-modes";
import type { QuestionPlan } from "@/lib/prepkit/question-plan";
import { RUBRIC_VERSION, type RubricRef } from "@/lib/prepkit/rubric";
import type { db as defaultDb } from "@/server/db/client";
import {
  companies,
  interviewReports,
  interviewSessions,
  interviewTurns,
  jobs,
  listings,
  originalQuestions,
  roadmapNodes,
  roadmaps,
  rubricScores,
} from "@/server/db/schema";

import { createInterview } from "./interview";
import { stepNodeSql } from "./roadmaps";

/**
 * Targeted prep (prompt 67, Phase 1). Every function takes the member id from
 * the verified session and rechecks ownership of each supplied id; a foreign
 * or missing job answers NOT_FOUND. No model is called here: the browser
 * makes every model call with the member's key and sends back structured
 * results, which are checked again before anything is stored.
 */
type Database = typeof defaultDb;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type JobRow = typeof jobs.$inferSelect;

export class JobError extends Error {
  constructor(readonly code: "BAD_REQUEST" | "NOT_FOUND" | "CONFLICT") {
    super(code);
    this.name = "JobError";
  }
}
const sha = (value: string) => createHash("sha256").update(value).digest("hex");

async function lockMember(tx: Tx, userId: string) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`jobs:${userId}`}, 0))`,
  );
}
async function ownedJob(db: Tx | Database, userId: string, id: string) {
  const [row] = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.id, id), eq(jobs.userId, userId)))
    .limit(1);
  if (!row) throw new JobError("NOT_FOUND");
  return row;
}
// ── Start: what the browser needs before anything about the job is sent ────

/**
 * The reviewed question bank, and nothing derived from the
 * job: the post stays in the browser until the member consents.
 */
export async function jobStart(
  db: Database,
  locale: InterviewSettings["language"],
) {
  const rows = await db
    .select({
      id: originalQuestions.id,
      kind: originalQuestions.kind,
      topicId: originalQuestions.topicId,
      copies: originalQuestions.copies,
    })
    .from(originalQuestions)
    .where(eq(originalQuestions.status, "approved"))
    .orderBy(asc(originalQuestions.slug));
  const bank: BankQuestion[] = rows.map((row) => ({
    id: row.id,
    title: (row.copies[locale] ?? row.copies.en)?.title ?? "",
    topicId: row.topicId,
    mode: originalQuestionMode(row.kind, row.topicId),
  }));
  return {
    bank: bank.filter((item) => item.title),
  };
}

// ── Create ──────────────────────────────────────────────────────────────────

export async function createJob(db: Database, userId: string, raw: unknown) {
  const parsed = jobCreate.safeParse(raw);
  if (!parsed.success) throw new JobError("BAD_REQUEST");
  const input: JobCreate = parsed.data;
  // Recheck every job-post quote here; keep resume quotes only when the
  // member chose to store them (they were checked in the browser).
  const verified = verifyBrief(input.brief, input.jobPost, null);
  const brief = briefForStorage(
    {
      ...verified,
      requirements: verified.requirements.map((item) => {
        const original = input.brief.requirements.find(
          (candidate) => candidate.id === item.id,
        );
        return {
          ...item,
          resumeQuote: original?.resumeQuote ?? null,
          resumeEvidence: Boolean(
            input.resumeProvided &&
              (original?.resumeQuote || original?.resumeEvidence),
          ),
        };
      }),
    },
    input.includeResumeLines,
  );
  if (brief.postKind !== "job_post" || brief.requirements.length === 0)
    throw new JobError("BAD_REQUEST");
  const requestHash = sha(JSON.stringify(input));
  return db.transaction(async (tx) => {
    await lockMember(tx, userId);
    const [existing] = await tx
      .select()
      .from(jobs)
      .where(and(eq(jobs.userId, userId), eq(jobs.requestId, input.requestId)))
      .limit(1);
    if (existing) {
      if (existing.requestHash !== requestHash) throw new JobError("CONFLICT");
      return existing;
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
      if (!company) throw new JobError("BAD_REQUEST");
    }
    const now = new Date();
    const [row] = await tx
      .insert(jobs)
      .values({
        userId,
        requestId: input.requestId,
        requestHash,
        language: input.language,
        title: brief.title,
        companyId: input.companyId,
        companyName: brief.company,
        interviewDate: input.interviewDate,
        roundType: input.roundType,
        jobPost: input.jobPost,
        jobPostHash: sha(input.jobPost),
        brief,
        includesResumeLines: input.includeResumeLines,
        resumeProvided: input.resumeProvided,
        promptVersions: { brief: input.promptVersion },
        consentVersion: input.consent,
        consentAt: now,
      })
      .returning();
    if (!row) throw new JobError("CONFLICT");
    return row;
  });
}

// ── Edit ────────────────────────────────────────────────────────────────────

export async function updateJob(
  db: Database,
  userId: string,
  input: {
    jobId: string;
    brief?: BriefEdit;
    interviewDate?: string | null;
    roundType?: JobRoundType | null;
  },
) {
  return db.transaction(async (tx) => {
    const job = await ownedJob(tx, userId, input.jobId);
    const brief = input.brief
      ? applyBriefEdit(job.brief, input.brief)
      : job.brief;
    if (!brief.requirements.length) throw new JobError("BAD_REQUEST");
    if (input.roundType && !JOB_ROUND_TYPES.includes(input.roundType))
      throw new JobError("BAD_REQUEST");
    const [row] = await tx
      .update(jobs)
      .set({
        brief,
        title: brief.title,
        companyName: brief.company,
        ...(input.interviewDate !== undefined
          ? { interviewDate: input.interviewDate }
          : {}),
        ...(input.roundType !== undefined
          ? { roundType: input.roundType }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(jobs.id, job.id))
      .returning();
    return row as JobRow;
  });
}

// ── Question set ────────────────────────────────────────────────────────────

export async function saveQuestionSet(
  db: Database,
  userId: string,
  input: { jobId: string; set: JobQuestionSet; promptVersion: string },
) {
  return db.transaction(async (tx) => {
    const job = await ownedJob(tx, userId, input.jobId);
    const bankIds = input.set.questions.flatMap((item) =>
      item.bankId ? [item.bankId] : [],
    );
    const approved = bankIds.length
      ? await tx
          .select({ id: originalQuestions.id })
          .from(originalQuestions)
          .where(
            and(
              inArray(originalQuestions.id, bankIds),
              eq(originalQuestions.status, "approved"),
            ),
          )
      : [];
    if (
      questionSetProblem(
        input.set,
        job.brief,
        new Set(approved.map((item) => item.id)),
      )
    )
      throw new JobError("BAD_REQUEST");
    const [row] = await tx
      .update(jobs)
      .set({
        questionSet: input.set,
        promptVersions: {
          ...job.promptVersions,
          questions: input.promptVersion,
        },
        updatedAt: new Date(),
      })
      .where(eq(jobs.id, job.id))
      .returning();
    return row as JobRow;
  });
}

// ── Rounds ──────────────────────────────────────────────────────────────────

/** The plan and rubric of one round: every question of that mode. */
export function roundPlan(
  set: JobQuestionSet,
  mode: InterviewSettings["mode"],
  topics: ReadonlyMap<string, string>,
): { plan: QuestionPlan; rubric: RubricRef } | null {
  const items = set.questions.filter((item) => item.mode === mode);
  if (!items.length) return null;
  const dims = new Set(
    items.flatMap((item) => (item.dimension ? [item.dimension] : [])),
  );
  return {
    plan: {
      version: 1,
      items: items.map((item) => ({
        id: item.id,
        text: item.text,
        followUps: item.followUps,
        dimension: item.dimension,
        source: {
          kind: item.bankId ? "original" : "generated",
          id: item.bankId,
          topicId: item.bankId ? (topics.get(item.bankId) ?? null) : null,
        },
      })),
    },
    rubric: {
      version: RUBRIC_VERSION,
      extensions: mode === "genai" ? ["ai_engineering"] : [],
      job: set.dimensions.filter((item) => dims.has(item.key)),
    },
  };
}

export async function startJobRound(
  db: Database,
  userId: string,
  input: {
    jobId: string;
    mode: InterviewSettings["mode"];
    requestId: string;
    persona: InterviewSettings["persona"];
    model: string;
  },
) {
  if (
    !INTERVIEW_MODES.includes(input.mode) ||
    !interviewModel.safeParse(input.model).success
  )
    throw new JobError("BAD_REQUEST");
  return db.transaction(async (tx) => {
    const [job] = await tx
      .select()
      .from(jobs)
      .where(and(eq(jobs.id, input.jobId), eq(jobs.userId, userId)))
      .for("update");
    if (!job) throw new JobError("NOT_FOUND");
    if (!job.questionSet) throw new JobError("CONFLICT");
    const [existing] = await tx
      .select({ id: interviewSessions.id })
      .from(interviewSessions)
      .where(
        and(
          eq(interviewSessions.userId, userId),
          eq(interviewSessions.requestId, input.requestId),
        ),
      )
      .limit(1);
    const bankIds = job.questionSet.questions.flatMap((item) =>
      item.bankId ? [item.bankId] : [],
    );
    const topics = new Map(
      (bankIds.length
        ? await tx
            .select({
              id: originalQuestions.id,
              topicId: originalQuestions.topicId,
            })
            .from(originalQuestions)
            .where(inArray(originalQuestions.id, bankIds))
        : []
      ).map((row) => [row.id, row.topicId]),
    );
    const round = roundPlan(job.questionSet, input.mode, topics);
    if (!round) throw new JobError("BAD_REQUEST");
    const created = await createInterview(
      userId,
      {
        requestId: input.requestId,
        mode: input.mode,
        persona: input.persona,
        language: job.language,
        companyId: job.companyId,
        provider: "openrouter",
        model: input.model,
      },
      tx as unknown as Database,
      { kind: "job", jobId: job.id, plan: round.plan, rubric: round.rubric },
    );
    if (!existing)
      await tx
        .update(jobs)
        .set({ roundsStarted: job.roundsStarted + 1, updatedAt: new Date() })
        .where(eq(jobs.id, job.id));
    return { sessionId: created.session.id };
  });
}

// ── Gap plan ───────────────────────────────────────────────────────────────

const words = (text: string) =>
  new Set(
    text
      .toLowerCase()
      .normalize("NFKC")
      .split(/[^\p{L}\p{N}+#]+/u)
      .filter((word) => word.length > 2),
  );
function rank<T extends { title: string }>(
  wanted: Set<string>,
  items: T[],
  limit: number,
): T[] {
  return items
    .map((item, index) => {
      let score = 0;
      for (const word of words(item.title)) if (wanted.has(word)) score++;
      return { item, score, index };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.item);
}

/** The only resources a gap plan may point to, chosen on the server. */
export async function gapCandidates(
  db: Database | Tx,
  job: Pick<JobRow, "brief" | "language">,
): Promise<GapCandidate[]> {
  const wanted = words(
    job.brief.requirements.map((item) => item.text).join(" "),
  );
  const [listingRows, stepRows, questionRows] = await Promise.all([
    db
      .select({ id: listings.id, title: listings.title })
      .from(listings)
      .where(eq(listings.status, "approved"))
      .orderBy(asc(listings.slug)),
    db
      .select({ id: roadmapNodes.id, title: roadmapNodes.title })
      .from(roadmapNodes)
      .innerJoin(roadmaps, eq(roadmaps.id, roadmapNodes.roadmapId))
      .where(
        and(
          eq(roadmaps.status, "approved"),
          stepNodeSql("prepkit_roadmap_nodes"),
        ),
      )
      .orderBy(asc(roadmapNodes.id)),
    db
      .select({ id: originalQuestions.id, copies: originalQuestions.copies })
      .from(originalQuestions)
      .where(eq(originalQuestions.status, "approved"))
      .orderBy(asc(originalQuestions.slug)),
  ]);
  const questionsWithTitle = questionRows.map((row) => ({
    id: row.id,
    title: (row.copies[job.language] ?? row.copies.en)?.title ?? "",
  }));
  return [
    ...rank(wanted, listingRows, 8).map((item) => ({
      id: `listing:${item.id}`,
      title: item.title,
      kind: "listing",
    })),
    ...rank(wanted, stepRows, 8).map((item) => ({
      id: `step:${item.id}`,
      title: item.title,
      kind: "step",
    })),
    ...rank(wanted, questionsWithTitle, 8).map((item) => ({
      id: `question:${item.id}`,
      title: item.title,
      kind: "question",
    })),
    ...(featureFlags().weaknessLoop
      ? (
          ["correctness", "communication", "tradeoffs", "ai_fluency"] as const
        ).map((dimension) => ({
          id: `drill:${dimension}`,
          title: dimension,
          kind: "drill",
        }))
      : []),
  ];
}

/** Everything the browser needs to ask for a gap plan, for one owned job. */
export async function jobGapContext(
  db: Database,
  userId: string,
  jobId: string,
) {
  const job = await ownedJob(db, userId, jobId);
  const sessions = await db
    .select({ id: interviewSessions.id })
    .from(interviewSessions)
    .innerJoin(
      interviewReports,
      eq(interviewReports.sessionId, interviewSessions.id),
    )
    .where(
      and(
        eq(interviewSessions.userId, userId),
        eq(interviewSessions.jobId, job.id),
      ),
    );
  if (!sessions.length) throw new JobError("CONFLICT");
  const ids = sessions.map((row) => row.id);
  const [turns, scores, candidates] = await Promise.all([
    db
      .select({
        id: interviewTurns.id,
        role: interviewTurns.role,
        content: interviewTurns.content,
      })
      .from(interviewTurns)
      .where(
        and(
          inArray(interviewTurns.sessionId, ids),
          eq(interviewTurns.role, "user"),
        ),
      )
      .orderBy(asc(interviewTurns.createdAt)),
    db
      .select({ dimension: rubricScores.dimension, score: rubricScores.score })
      .from(rubricScores)
      .where(
        and(
          eq(rubricScores.userId, userId),
          inArray(rubricScores.sessionId, ids),
        ),
      ),
    gapCandidates(db, job),
  ]);
  return {
    brief: job.brief,
    hasResume: job.resumeProvided,
    language: job.language,
    turns,
    scores,
    candidates,
  };
}

export async function saveGapPlan(
  db: Database,
  userId: string,
  input: { jobId: string; plan: GapPlan; promptVersion: string },
) {
  const context = await jobGapContext(db, userId, input.jobId);
  const plan = normalizeGapPlan(input.plan, {
    brief: context.brief,
    hasResume: context.hasResume,
    turns: context.turns,
    candidates: new Set(context.candidates.map((item) => item.id)),
  });
  const [row] = await db
    .update(jobs)
    .set({
      gapPlan: plan,
      gapPlanFull: true,
      promptVersions: sql`${jobs.promptVersions} || ${JSON.stringify({ gaps: input.promptVersion })}::jsonb`,
      updatedAt: new Date(),
    })
    .where(and(eq(jobs.id, input.jobId), eq(jobs.userId, userId)))
    .returning();
  if (!row) throw new JobError("NOT_FOUND");
  return row;
}

// ── Reads, delete, export ──────────────────────────────────────────────────

export async function listJobs(db: Database, userId: string) {
  return db
    .select({
      id: jobs.id,
      title: jobs.title,
      companyName: jobs.companyName,
      interviewDate: jobs.interviewDate,
      createdAt: jobs.createdAt,
      hasQuestions: sql<boolean>`${jobs.questionSet} is not null`,
      hasGapPlan: sql<boolean>`${jobs.gapPlan} is not null`,
    })
    .from(jobs)
    .where(eq(jobs.userId, userId))
    .orderBy(desc(jobs.createdAt))
    .limit(100);
}

export type CandidateLink = { title: string; href: string; kind: string };

async function resolveCandidates(
  db: Database,
  ids: string[],
  language: string,
): Promise<Record<string, CandidateLink>> {
  const of = (kind: string) =>
    ids
      .filter((id) => id.startsWith(`${kind}:`))
      .map((id) => id.slice(kind.length + 1));
  const out: Record<string, CandidateLink> = {};
  const listingIds = of("listing");
  const stepIds = of("step");
  const questionIds = of("question");
  if (listingIds.length)
    for (const row of await db
      .select({ id: listings.id, title: listings.title, slug: listings.slug })
      .from(listings)
      .where(
        and(inArray(listings.id, listingIds), eq(listings.status, "approved")),
      ))
      out[`listing:${row.id}`] = {
        kind: "listing",
        title: row.title,
        href: `/listings/${row.slug}`,
      };
  if (stepIds.length)
    for (const row of await db
      .select({
        id: roadmapNodes.id,
        title: roadmapNodes.title,
        slug: roadmaps.slug,
      })
      .from(roadmapNodes)
      .innerJoin(roadmaps, eq(roadmaps.id, roadmapNodes.roadmapId))
      .where(
        and(inArray(roadmapNodes.id, stepIds), eq(roadmaps.status, "approved")),
      ))
      out[`step:${row.id}`] = {
        kind: "step",
        title: row.title,
        href: `/roadmaps/${row.slug}`,
      };
  if (questionIds.length)
    for (const row of await db
      .select({
        id: originalQuestions.id,
        slug: originalQuestions.slug,
        copies: originalQuestions.copies,
      })
      .from(originalQuestions)
      .where(
        and(
          inArray(originalQuestions.id, questionIds),
          eq(originalQuestions.status, "approved"),
        ),
      ))
      out[`question:${row.id}`] = {
        kind: "question",
        title: (row.copies[language] ?? row.copies.en)?.title ?? row.slug,
        href: `/questions/practice/${row.slug}`,
      };
  for (const id of ids.filter((value) => value.startsWith("drill:")))
    out[id] = { kind: "drill", title: id.slice(6), href: "/member/drills" };
  return out;
}

/** One owned job with its rounds, resolved next steps and dated plan. */
export async function readJob(
  db: Database,
  userId: string,
  jobId: string,
  today: string = new Date().toISOString().slice(0, 10),
) {
  const job = await ownedJob(db, userId, jobId);
  const rounds = await db
    .select({
      id: interviewSessions.id,
      mode: interviewSessions.mode,
      status: interviewSessions.status,
      startedAt: interviewSessions.startedAt,
      reported: sql<boolean>`${interviewReports.sessionId} is not null`,
    })
    .from(interviewSessions)
    .leftJoin(
      interviewReports,
      eq(interviewReports.sessionId, interviewSessions.id),
    )
    .where(
      and(
        eq(interviewSessions.userId, userId),
        eq(interviewSessions.jobId, job.id),
      ),
    )
    .orderBy(asc(interviewSessions.startedAt));
  const ids = [
    ...new Set(
      job.gapPlan?.gaps.flatMap((gap) =>
        gap.nextSteps.map((step) => step.candidateId),
      ) ?? [],
    ),
  ];
  const links = await resolveCandidates(db, ids, job.language);
  const days =
    job.interviewDate && job.gapPlan
      ? datedPlan({
          today,
          interviewDate: job.interviewDate,
          gaps: job.gapPlan.gaps,
        })
      : null;
  return {
    job: {
      id: job.id,
      title: job.title,
      companyId: job.companyId,
      companyName: job.companyName,
      interviewDate: job.interviewDate,
      roundType: job.roundType,
      language: job.language,
      brief: job.brief,
      includesResumeLines: job.includesResumeLines,
      resumeProvided: job.resumeProvided,
      questionSet: job.questionSet,
      gapPlan: job.gapPlan,
      gapPlanFull: job.gapPlanFull,
      roundsStarted: job.roundsStarted,
      createdAt: job.createdAt.toISOString(),
      consentAt: job.consentAt.toISOString(),
    },
    rounds: rounds.map((row) => ({
      ...row,
      startedAt: row.startedAt.toISOString(),
    })),
    links,
    datedPlan: days,
  };
}

export async function deleteJob(db: Database, userId: string, jobId: string) {
  // Idempotent; reveals nothing about a foreign id. Sessions stay, unlinked.
  await db.delete(jobs).where(and(eq(jobs.id, jobId), eq(jobs.userId, userId)));
  return { deleted: true as const };
}

/** The member's own job records for the account export. */
export async function exportJobs(db: Database, userId: string) {
  const rows = await db
    .select()
    .from(jobs)
    .where(eq(jobs.userId, userId))
    .orderBy(asc(jobs.createdAt));
  return rows.map(
    ({ userId: _owner, requestHash: _hash, jobPostHash: _post, ...row }) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      consentAt: row.consentAt.toISOString(),
    }),
  );
}
