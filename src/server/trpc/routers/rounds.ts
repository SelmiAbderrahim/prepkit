import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { INTERVIEW_LANGUAGES, interviewModel } from "@/lib/prepkit/interview";
import { scenarioFindings } from "@/lib/prepkit/scenarios";
import { InterviewError } from "@/server/prepkit/interview";
import {
  type PrepkitRateLimitScope,
  checkPrepkitRateLimit,
} from "@/server/prepkit/rate-limits";
import {
  RoundError,
  gradeRound,
  myRounds,
  roundContext,
  startRound,
  submitFindings,
} from "@/server/prepkit/scenarios";

import { type Context, createTRPCRouter, featureProcedure } from "../init";

/**
 * `rounds.*` — AI-allowed round practice (prompt 67, Phase 5). Member
 * procedures of the `aiRounds` feature. The answer key is returned only after
 * findings are stored. Model calls run in the browser with the member's key.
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
    if (error instanceof RoundError)
      throw new TRPCError({
        code: error.code,
        message: ctx.t(
          error.code === "NOT_FOUND"
            ? "notFound"
            : error.code === "CONFLICT"
              ? "roundConflict"
              : "roundValidation",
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

const procedure = featureProcedure("aiRounds");
const language = z.enum(INTERVIEW_LANGUAGES);
const attempt = z.object({ attemptId: z.string().uuid(), language }).strict();

export const roundsRouter = createTRPCRouter({
  start: procedure
    .input(
      z
        .object({
          slug: z
            .string()
            .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
            .max(100),
          requestId: z.string().uuid(),
          model: interviewModel,
          language,
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      safely(ctx, async () => {
        await limit(ctx, "prepkit.rounds.write");
        return startRound(ctx.db, ctx.session.user.id, input);
      }),
    ),
  context: procedure.input(attempt).query(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.rounds.read");
      return roundContext(
        ctx.db,
        ctx.session.user.id,
        input.attemptId,
        input.language,
      );
    }),
  ),
  submitFindings: procedure
    .input(attempt.extend({ findings: scenarioFindings }).strict())
    .mutation(({ ctx, input }) =>
      safely(ctx, async () => {
        await limit(ctx, "prepkit.rounds.write");
        return submitFindings(ctx.db, ctx.session.user.id, {
          attemptId: input.attemptId,
          findings: input.findings,
          locale: input.language,
        });
      }),
    ),
  grade: procedure
    .input(
      z
        .object({
          attemptId: z.string().uuid(),
          grade: z.unknown(),
          promptVersion: z.string().regex(/^round-(review|direct)@\d+$/),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      safely(ctx, async () => {
        await limit(ctx, "prepkit.rounds.write");
        return gradeRound(ctx.db, ctx.session.user.id, {
          attemptId: input.attemptId,
          grade: input.grade,
          promptVersion: input.promptVersion,
        });
      }),
    ),
  mine: procedure
    .input(z.object({ language }).strict())
    .query(({ ctx, input }) =>
      safely(ctx, async () => {
        await limit(ctx, "prepkit.rounds.read");
        return myRounds(ctx.db, ctx.session.user.id, input.language);
      }),
    ),
});
