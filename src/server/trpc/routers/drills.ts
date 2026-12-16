import { TRPCError } from "@trpc/server";
import { z } from "zod";

import {
  drillReference,
  drillStart,
  drillSubmit,
  topicDrillAdd,
} from "@/lib/prepkit/drills";
import { INTERVIEW_LANGUAGES } from "@/lib/prepkit/interview";
import {
  DrillError,
  addTopicDrills,
  deleteDrill,
  drillOverview,
  readDrill,
  reportFoot,
  startDrill,
  submitDrill,
  topicDrillTopics,
} from "@/server/prepkit/drills";
import { InterviewError } from "@/server/prepkit/interview";
import {
  type PrepkitRateLimitScope,
  checkPrepkitRateLimit,
} from "@/server/prepkit/rate-limits";

import { type Context, createTRPCRouter, featureProcedure } from "../init";

/**
 * `drills.*` — the weakness loop (prompt 67, Phase 2). Member procedures of
 * the `weaknessLoop` feature (NOT_FOUND while it is off) with their own rate
 * limits. The drill answer itself goes through `interview.prepare` and
 * `interview.complete`, so it is one accepted practice message. No procedure accepts a provider key or calls a model.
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
    if (error instanceof DrillError)
      throw new TRPCError({
        code: error.code,
        message: ctx.t(
          error.code === "NOT_FOUND"
            ? "notFound"
            : error.code === "CONFLICT"
              ? "drillConflict"
              : "drillValidation",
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

const procedure = featureProcedure("weaknessLoop");

export const drillsRouter = createTRPCRouter({
  overview: procedure.query(({ ctx }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.drills.read");
      return drillOverview(ctx.db, ctx.session.user.id);
    }),
  ),
  reportFoot: procedure.query(({ ctx }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.drills.read");
      return reportFoot(ctx.db, ctx.session.user.id);
    }),
  ),
  read: procedure.input(drillReference).query(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.drills.read");
      return readDrill(ctx.db, ctx.session.user.id, input.drillId);
    }),
  ),
  start: procedure.input(drillStart).mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.drills.write");
      return startDrill(ctx.db, ctx.session.user.id, input);
    }),
  ),
  submit: procedure.input(drillSubmit).mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.drills.write");
      const result = await submitDrill(ctx.db, ctx.session.user.id, input);
      return { attempt: result.attempt, state: result.drill.state };
    }),
  ),
  delete: procedure.input(drillReference).mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.drills.write");
      return deleteDrill(ctx.db, ctx.session.user.id, input.drillId);
    }),
  ),
  topics: procedure.query(({ ctx }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.drills.read");
      return topicDrillTopics(ctx.db);
    }),
  ),
  addTopic: procedure
    .input(
      topicDrillAdd.extend({ language: z.enum(INTERVIEW_LANGUAGES) }).strict(),
    )
    .mutation(({ ctx, input }) =>
      safely(ctx, async () => {
        await limit(ctx, "prepkit.drills.write");
        return addTopicDrills(ctx.db, ctx.session.user.id, input);
      }),
    ),
});
