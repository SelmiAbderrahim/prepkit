import { createHash } from "node:crypto";
import { containsSecretShape } from "@/lib/prepkit/anonymous-state";
import { itemReportInput } from "@/lib/prepkit/item-report-input";
import { editorialAuditEvents } from "@/server/db/schema";
import {
  MemberActionError,
  createItemReport,
} from "@/server/prepkit/member-actions";
import { checkPrepkitRateLimit } from "@/server/prepkit/rate-limits";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { createTRPCRouter, protectedProcedure } from "../init";

/** Legal correction intake reuses the item-report queue; it never edits content. */
export const legalReportsRouter = createTRPCRouter({
  create: protectedProcedure
    .input(z.unknown())
    .mutation(async ({ ctx, input }) => {
      const parsed = itemReportInput.safeParse(input);
      if (!parsed.success || containsSecretShape(parsed.data.details))
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: ctx.t("memberActionValidation"),
        });
      const allowed = await checkPrepkitRateLimit("prepkit.members.report", {
        ip: ctx.ip,
        subject: ctx.session.user.id,
      });
      if (!allowed.ok)
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: ctx.t("memberActionRateLimit"),
        });
      try {
        return await ctx.db.transaction(async (tx) => {
          const report = await createItemReport(
            tx as unknown as typeof ctx.db,
            ctx.session.user.id,
            parsed.data,
          );
          await tx
            .insert(editorialAuditEvents)
            .values({
              actorUserId: ctx.session.user.id,
              aggregate: "item_report",
              entityId: report.id,
              action: "legal_report_received",
              reason: parsed.data.reason,
              idempotencyKey: `legal-report:${report.id}`,
              requestHash: createHash("sha256")
                .update(JSON.stringify(parsed.data))
                .digest("hex"),
            })
            .onConflictDoNothing();
          return report;
        });
      } catch (error) {
        if (error instanceof MemberActionError)
          throw new TRPCError({
            code: error.code,
            message: ctx.t(
              error.code === "NOT_FOUND"
                ? "memberActionNotFound"
                : "memberActionConflict",
            ),
          });
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: ctx.t("internal"),
        });
      }
    }),
});
