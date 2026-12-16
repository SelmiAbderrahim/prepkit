import {
  CompanyChangeError,
  markChangesSeen,
  unseenChanges,
} from "@/server/prepkit/company-changes";
import { TRPCError } from "@trpc/server";

import { type Context, createTRPCRouter, featureProcedure } from "../init";

/**
 * `companyChanges.*` (prompt 67, Phase 4). Member procedures read and clear the in-app notice
 * of AI-policy changes. Every procedure is absent while `changeAlerts` is off.
 */
async function safely<T>(ctx: Context, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    if (error instanceof CompanyChangeError)
      throw new TRPCError({
        code: error.code,
        message: ctx.t(
          error.code === "NOT_FOUND"
            ? "notFound"
            : error.code === "FORBIDDEN"
              ? "forbidden"
              : error.code === "CONFLICT"
                ? "companyChangeConflict"
                : "companyChangeValidation",
        ),
      });
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: ctx.t("internal"),
    });
  }
}
const member = featureProcedure("changeAlerts");

export const companyChangesRouter = createTRPCRouter({
  notice: member.query(({ ctx }) =>
    safely(ctx, () => unseenChanges(ctx.db, ctx.session.user.id)),
  ),
  markSeen: member.mutation(({ ctx }) =>
    safely(ctx, () => markChangesSeen(ctx.db, ctx.session.user.id)),
  ),
});
