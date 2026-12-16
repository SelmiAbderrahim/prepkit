import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { LIVE_GUIDE_IDS } from "@/lib/prepkit/guide/ids";
import {
  completeGuide,
  readGuidePreferences,
  setGuideLauncher,
} from "@/server/prepkit/guides";

import { type Context, createTRPCRouter, protectedProcedure } from "../init";

/**
 * `guide.*` (prompt 71 P7.1, ported from Pulsy's engagement router): the
 * caller's own "Guide me" preferences. Signed-in members only; every read
 * and write is scoped to `ctx.session.user.id`. `complete` accepts nothing
 * but an id of `LIVE_GUIDE_IDS` and is idempotent. Nothing here logs.
 */
function parse<T extends z.ZodTypeAny>(
  ctx: Context,
  schema: T,
  value: unknown,
): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new TRPCError({ code: "BAD_REQUEST", message: ctx.t("badRequest") });
  return result.data;
}

async function safely<T>(ctx: Context, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: ctx.t("internal"),
    });
  }
}

export const guideInput = {
  setLauncher: z.object({ enabled: z.boolean() }).strict(),
  complete: z.enum(LIVE_GUIDE_IDS),
};

export const guideRouter = createTRPCRouter({
  /** Whether the launcher shows, and the guides the member finished. */
  preferences: protectedProcedure.query(({ ctx }) =>
    safely(ctx, () => readGuidePreferences(ctx.db, ctx.session.user.id)),
  ),

  /** Show or hide the "Guide me" launcher. */
  setLauncher: protectedProcedure
    .input(z.unknown())
    .mutation(({ ctx, input }) => {
      const data = parse(ctx, guideInput.setLauncher, input);
      return safely(ctx, () =>
        setGuideLauncher(ctx.db, ctx.session.user.id, data.enabled),
      );
    }),

  /** Record a finished live guide once; a repeat changes nothing. */
  complete: protectedProcedure.input(z.unknown()).mutation(({ ctx, input }) => {
    const guide = parse(ctx, guideInput.complete, input);
    return safely(ctx, () => completeGuide(ctx.db, ctx.session.user.id, guide));
  }),
});
