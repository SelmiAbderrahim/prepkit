import { TRPCError } from "@trpc/server";
import { z } from "zod";

import {
  INTERVIEW_LANGUAGES,
  INTERVIEW_MODES,
  INTERVIEW_PERSONAS,
  interviewModel,
} from "@/lib/prepkit/interview";
import {
  JOB_ROUND_TYPES,
  briefEdit,
  gapPlan,
  interviewDay,
  jobQuestionSet,
} from "@/lib/prepkit/jobs";
import { InterviewError } from "@/server/prepkit/interview";
import {
  JobError,
  createJob,
  deleteJob,
  exportJobs,
  jobGapContext,
  jobStart,
  listJobs,
  readJob,
  saveGapPlan,
  saveQuestionSet,
  startJobRound,
  updateJob,
} from "@/server/prepkit/jobs";
import {
  type PrepkitRateLimitScope,
  checkPrepkitRateLimit,
} from "@/server/prepkit/rate-limits";

import { type Context, createTRPCRouter, featureProcedure } from "../init";

/**
 * `jobs.*` — targeted prep for a specific job (prompt 67, Phase 1). Every
 * procedure is a member procedure of the `targetedPrep` feature (NOT_FOUND
 * while it is off), reads the member from the session, rechecks ownership of
 * each id, and has its own rate limit.
 * No procedure accepts a provider key or calls a model.
 */
type AuthedContext = Context & { session: { user: { id: string } } };

async function limit(ctx: AuthedContext, scope: PrepkitRateLimitScope) {
  const result = await checkPrepkitRateLimit(scope, {
    ip: ctx.ip,
    subject: ctx.session.user.id,
  });
  if (!result.ok)
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: ctx.t("tooManyRequests"),
    });
}

async function safely<T>(ctx: Context, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    if (error instanceof JobError)
      throw new TRPCError({
        code: error.code,
        message: ctx.t(
          error.code === "NOT_FOUND"
            ? "notFound"
            : error.code === "CONFLICT"
              ? "jobConflict"
              : "jobValidation",
        ),
      });
    if (error instanceof InterviewError)
      throw new TRPCError({ code: error.code, message: ctx.t(error.key) });
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: ctx.t("internal"),
    });
  }
}

function parse<T extends z.ZodTypeAny>(
  ctx: Context,
  schema: T,
  value: unknown,
) {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: ctx.t("jobValidation"),
    });
  return result.data as z.output<T>;
}

const member = featureProcedure("targetedPrep");
const id = z.object({ jobId: z.string().uuid() }).strict();
const day = interviewDay;
const version = z.string().min(1).max(40);

export const jobsRouter = createTRPCRouter({
  /** The reviewed bank; nothing about the job is sent. */
  start: member.input(z.unknown().optional()).query(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.jobs.read");
      const { language } = parse(
        ctx,
        z.object({ language: z.enum(INTERVIEW_LANGUAGES) }).strict(),
        input ?? { language: ctx.locale },
      );
      return jobStart(ctx.db, language);
    }),
  ),

  /** Store a job after consent. Idempotent by request id. */
  create: member.input(z.unknown()).mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.jobs.write");
      const row = await createJob(ctx.db, ctx.session.user.id, input);
      return { jobId: row.id };
    }),
  ),

  update: member.input(z.unknown()).mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.jobs.write");
      const data = parse(
        ctx,
        id
          .extend({
            brief: briefEdit.optional(),
            interviewDate: day.nullable().optional(),
            roundType: z.enum(JOB_ROUND_TYPES).nullable().optional(),
          })
          .strict(),
        input,
      );
      await updateJob(ctx.db, ctx.session.user.id, data);
      return { saved: true as const };
    }),
  ),

  saveQuestions: member.input(z.unknown()).mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.jobs.write");
      const data = parse(
        ctx,
        id.extend({ set: jobQuestionSet, promptVersion: version }).strict(),
        input,
      );
      await saveQuestionSet(ctx.db, ctx.session.user.id, data);
      return { saved: true as const };
    }),
  ),

  /** Open one round as a practice session; counts toward the Free round. */
  startRound: member.input(z.unknown()).mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.jobs.write");
      const data = parse(
        ctx,
        id
          .extend({
            mode: z.enum(INTERVIEW_MODES),
            requestId: z.string().uuid(),
            persona: z.enum(INTERVIEW_PERSONAS),
            model: interviewModel,
          })
          .strict(),
        input,
      );
      return startJobRound(ctx.db, ctx.session.user.id, data);
    }),
  ),

  gapContext: member.input(z.unknown()).query(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.jobs.read");
      return jobGapContext(
        ctx.db,
        ctx.session.user.id,
        parse(ctx, id, input).jobId,
      );
    }),
  ),

  saveGapPlan: member.input(z.unknown()).mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.jobs.write");
      const data = parse(
        ctx,
        id.extend({ plan: gapPlan, promptVersion: version }).strict(),
        input,
      );
      const row = await saveGapPlan(ctx.db, ctx.session.user.id, data);
      return { full: row.gapPlanFull };
    }),
  ),

  list: member.query(({ ctx }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.jobs.read");
      return listJobs(ctx.db, ctx.session.user.id);
    }),
  ),

  read: member.input(z.unknown()).query(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.jobs.read");
      return readJob(ctx.db, ctx.session.user.id, parse(ctx, id, input).jobId);
    }),
  ),

  delete: member.input(z.unknown()).mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.jobs.write");
      return deleteJob(
        ctx.db,
        ctx.session.user.id,
        parse(ctx, id, input).jobId,
      );
    }),
  ),

  /** A JSON copy of the member's jobs. */
  export: member.mutation(({ ctx }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.jobs.read");
      return exportJobs(ctx.db, ctx.session.user.id);
    }),
  ),
});
