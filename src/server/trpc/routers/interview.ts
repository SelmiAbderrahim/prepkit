import {
  interviewComplete,
  interviewCreate,
  interviewPrepare,
  interviewReference,
  interviewRelease,
  interviewReport,
} from "@/lib/prepkit/interview";
import { check } from "@/lib/rate-limit";
import {
  InterviewError,
  completeInterviewTurn,
  createInterview,
  deleteInterview,
  finishInterview,
  prepareInterview,
  readInterview,
  releaseInterviewTurn,
} from "@/server/prepkit/interview";
import { eligibleInterviewModels } from "@/server/prepkit/interview-providers";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  type Context,
  PrepkitPracticeHint,
  createTRPCRouter,
  protectedProcedure,
} from "../init";

// T1/T4: no raw errors/callback payloads in logs or causes. All procedures use
// the verified session id; no provider key or user id exists in an input schema.
const procedure = protectedProcedure.use(async ({ ctx, next }) => {
  try {
    for (const [kind, id, limit] of [
      ["member", ctx.session.user.id, 30],
      ["ip", ctx.ip, 60],
    ] as const) {
      if (!id) continue;
      const result = await check(`prepkit.interview.${kind}`, id, {
        limit,
        windowMs: 60000,
      });
      if (!result.ok)
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: ctx.t("tooManyRequests"),
          cause: new PrepkitPracticeHint(
            limit,
            new Date(Date.now() + result.retryAfterMs).toISOString(),
          ),
        });
    }
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: ctx.t("interviewProviderUnavailable"),
    });
  }
  return next();
});
async function safely<T>(
  ctx: Context,
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof InterviewError)
      throw new TRPCError({
        code: error.code,
        message: ctx.t(error.key),
      });
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: ctx.t("interviewProviderUnavailable"),
    });
  }
}
// Parse after auth with locale-aware errors; unknown fields are never echoed.
function validated<T>(schema: z.ZodType<T>) {
  return procedure.input(z.unknown()).use(({ ctx, input, next }) => {
    const result = schema.safeParse(input);
    if (!result.success)
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: ctx.t("interviewValidation"),
      });
    return next({ ctx: { ...ctx, interviewInput: result.data } });
  });
}
export const interviewRouter = createTRPCRouter({
  models: procedure.query(({ ctx }) => safely(ctx, eligibleInterviewModels)),
  create: validated(interviewCreate).mutation(async ({ ctx }) => {
    return safely(ctx, () =>
      createInterview(ctx.session.user.id, ctx.interviewInput, ctx.db),
    );
  }),
  read: validated(interviewReference).query(({ ctx }) =>
    safely(ctx, () =>
      readInterview(ctx.session.user.id, ctx.interviewInput.sessionId, ctx.db),
    ),
  ),
  prepare: validated(interviewPrepare).mutation(async ({ ctx }) => {
    return safely(ctx, () =>
      prepareInterview(ctx.session.user.id, ctx.interviewInput, ctx.db),
    );
  }),
  complete: validated(interviewComplete).mutation(({ ctx }) =>
    safely(ctx, () =>
      completeInterviewTurn(ctx.session.user.id, ctx.interviewInput, ctx.db),
    ),
  ),
  release: validated(interviewRelease).mutation(({ ctx }) =>
    safely(ctx, () =>
      releaseInterviewTurn(ctx.session.user.id, ctx.interviewInput, ctx.db),
    ),
  ),
  finish: validated(
    interviewReference.extend({ report: interviewReport }).strict(),
  ).mutation(({ ctx }) =>
    safely(ctx, () =>
      finishInterview(
        ctx.session.user.id,
        ctx.interviewInput.sessionId,
        ctx.interviewInput.report,
        ctx.db,
      ),
    ),
  ),
  delete: validated(interviewReference).mutation(({ ctx }) =>
    safely(ctx, () =>
      deleteInterview(
        ctx.session.user.id,
        ctx.interviewInput.sessionId,
        ctx.db,
      ),
    ),
  ),
});
