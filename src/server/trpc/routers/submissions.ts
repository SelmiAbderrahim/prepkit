import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { verifyBotToken } from "@/lib/bot-defense";
import { itemReportInput } from "@/lib/prepkit/item-report-input";
import {
  submissionCreate,
  submissionResubmit,
} from "@/lib/prepkit/submissions";
import { checkGrowthRateLimit } from "@/server/prepkit/growth-rate-limits";
import {
  MemberActionError,
  createItemReport,
} from "@/server/prepkit/member-actions";
import { checkPrepkitRateLimit } from "@/server/prepkit/rate-limits";
import { checkBadgeForStatusToken } from "@/server/prepkit/submission-badges";
import {
  SubmissionError,
  createSubmission,
  resubmitSubmission,
  submissionByStatusToken,
  submissionDuplicateHint,
  verifyGuestSubmission,
} from "@/server/prepkit/submissions";

import {
  type Context,
  createTRPCRouter,
  protectedProcedure,
  publicProcedure,
} from "../init";

const unknownInput = z.unknown();

function stateMessage(ctx: Context, status: string) {
  const key =
    status === "draft"
      ? "submissionStateDraft"
      : status === "pending"
        ? "submissionStatePending"
        : status === "approved"
          ? "submissionStateApproved"
          : status === "rejected"
            ? "submissionStateRejected"
            : "submissionStateNeedsChanges";
  return ctx.t(key);
}

function parse<T>(
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  input: unknown,
  ctx: Context,
): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: ctx.t("submissionValidation"),
    });
  }
  return parsed.data;
}

async function safely<T>(ctx: Context, action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    if (error instanceof SubmissionError) {
      const key =
        error.reason === "badge_required"
          ? "submissionBadgeRequired"
          : error.reason === "badge_missing"
            ? "submissionBadgeMissing"
            : error.reason === "duplicate"
              ? "submissionDuplicate"
              : error.code === "NOT_FOUND"
                ? "submissionNotFound"
                : error.code === "FORBIDDEN"
                  ? "submissionForbidden"
                  : error.code === "CONFLICT"
                    ? "submissionConflict"
                    : "submissionValidation";
      throw new TRPCError({ code: error.code, message: ctx.t(key) });
    }
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: ctx.t("internal"),
    });
  }
}

async function creationGuard(
  ctx: Context,
  input: { email?: string; botToken?: string; identity?: string },
) {
  const identity =
    ctx.session?.user?.id ??
    input.identity ??
    (input.email
      ? createHash("sha256")
          .update(input.email.trim().toLowerCase())
          .digest("hex")
      : null);
  const allowed = await checkPrepkitRateLimit("prepkit.submissions.create", {
    ip: ctx.ip,
    subject: identity,
  });
  if (!allowed.ok) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: ctx.t("submissionRateLimit"),
    });
  }
  const bot = await verifyBotToken(input.botToken, {
    remoteip: ctx.ip ?? undefined,
  });
  if (!bot.ok) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: ctx.t("submissionBotDefense"),
    });
  }
}

/**
 * Report or suggest an edit for a public item (prompt 33). Sign-in is asked
 * for only when the member sends it; the report is moderation input and
 * never changes the item.
 */
const reportProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  const allowed = await checkPrepkitRateLimit("prepkit.members.report", {
    ip: ctx.ip,
    subject: ctx.session.user.id,
  });
  if (!allowed.ok) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: ctx.t("memberActionRateLimit"),
    });
  }
  return next({ ctx });
});

export const submissionsRouter = createTRPCRouter({
  report: reportProcedure
    .input(unknownInput)
    .mutation(async ({ ctx, input }) => {
      const parsed = itemReportInput.safeParse(input);
      if (!parsed.success) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: ctx.t("memberActionValidation"),
        });
      }
      try {
        return await createItemReport(ctx.db, ctx.session.user.id, parsed.data);
      } catch (error) {
        if (error instanceof MemberActionError) {
          throw new TRPCError({
            code: error.code,
            message: ctx.t(
              error.code === "NOT_FOUND"
                ? "memberActionNotFound"
                : "memberActionConflict",
            ),
          });
        }
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: ctx.t("internal"),
        });
      }
    }),
  create: publicProcedure.input(unknownInput).mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      const data = parse(submissionCreate, input, ctx);
      await creationGuard(ctx, data);
      const result = await createSubmission(ctx.db, {
        proposal: data.proposal,
        listingKind: data.listingKind,
        locale: data.locale,
        email: data.email,
        member: ctx.session?.user?.id
          ? {
              id: ctx.session.user.id,
              emailVerified: Boolean(ctx.session.user.emailVerified),
            }
          : null,
      });
      return {
        ...result,
        message:
          result.kind === "duplicate"
            ? ctx.t("submissionDuplicate")
            : stateMessage(ctx, result.status),
      };
    }),
  ),
  verifyGuest: publicProcedure.input(unknownInput).mutation(({ ctx, input }) =>
    safely(ctx, () => {
      const data = parse(
        z.object({ token: z.string().min(32).max(256) }).strict(),
        input,
        ctx,
      );
      return verifyGuestSubmission(ctx.db, data.token).then((result) => ({
        ...result,
        message: stateMessage(ctx, result.status),
      }));
    }),
  ),
  status: publicProcedure.input(unknownInput).query(({ ctx, input }) =>
    safely(ctx, () => {
      const data = parse(
        z.object({ token: z.string().min(32).max(256) }).strict(),
        input,
        ctx,
      );
      return submissionByStatusToken(ctx.db, data.token).then((result) => ({
        ...result,
        message: stateMessage(ctx, result.status),
      }));
    }),
  ),
  resubmit: publicProcedure.input(unknownInput).mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      const data = parse(submissionResubmit, input, ctx);
      await creationGuard(ctx, {
        ...data,
        identity: createHash("sha256").update(data.statusToken).digest("hex"),
      });
      return resubmitSubmission(ctx.db, data).then((result) => ({
        ...result,
        message:
          result.kind === "duplicate"
            ? ctx.t("submissionDuplicate")
            : stateMessage(ctx, result.status),
      }));
    }),
  ),
  /** Prompt 41: public duplicate hint shown while the form is filled in. */
  duplicateHint: publicProcedure.input(unknownInput).query(({ ctx, input }) =>
    safely(ctx, async () => {
      const data = parse(
        z.object({ url: z.string().trim().min(8).max(2048) }).strict(),
        input,
        ctx,
      );
      const allowed = await checkGrowthRateLimit(
        "prepkit.submissions.duplicate",
        { ip: ctx.ip, subject: null },
      );
      if (!allowed.ok) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: ctx.t("submissionRateLimit"),
        });
      }
      return submissionDuplicateHint(ctx.db, data.url);
    }),
  ),
  /**
   * Prompt 41: the submitter checks their optional badge. The private status
   * token is the only authority, and the fetch is the SSRF-limited verifier.
   */
  verifyBadge: publicProcedure.input(unknownInput).mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      const data = parse(
        z.object({ token: z.string().min(32).max(256) }).strict(),
        input,
        ctx,
      );
      const allowed = await checkGrowthRateLimit("prepkit.submissions.badge", {
        ip: ctx.ip,
        subject: createHash("sha256").update(data.token).digest("hex"),
      });
      if (!allowed.ok) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: ctx.t("badgeCheckRateLimit"),
        });
      }
      try {
        return await checkBadgeForStatusToken(ctx.db, data.token);
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === "submission_not_found"
        ) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: ctx.t("badgeCheckUnavailable"),
          });
        }
        throw error;
      }
    }),
  ),
});
