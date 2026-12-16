import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { DRILL_DAILY_CAP } from "@/lib/prepkit/access";
import { featureFlags } from "@/lib/prepkit/features";
import { interviewHistoryInput } from "@/lib/prepkit/interview-history";
import {
  DASHBOARD_RECENT_LIMIT,
  SAVED_PAGE_SIZE,
  accountDeleteInput,
  accountExportInput,
  accountLocaleInput,
  accountPreferencesInput,
  accountProfileInput,
} from "@/lib/prepkit/member-area";
import {
  DRILL_REMINDER_SETTINGS,
  POLICY_ALERT_SETTINGS,
} from "@/lib/prepkit/notifications";
import { FAVORITE_TARGET_TYPES } from "@/lib/prepkit/roadmaps";
import {
  AccountError,
  deleteAccount,
  exportAccountData,
  interviewHistory,
  interviewTrends,
  listSavedItems,
  progressSummaries,
  readAccountProfile,
  recentInterviews,
  savedTotals,
  skillProfile,
  updateAccountLocale,
  updateAccountPreferences,
  updateAccountProfile,
} from "@/server/prepkit/account";
import { valueBlocks } from "@/server/prepkit/dashboard-blocks";
import { FeatureOffError, requireFeature } from "@/server/prepkit/feature-gate";
import {
  readNotificationPreferences,
  updateNotificationPreferences,
} from "@/server/prepkit/notifications";
import {
  type PrepkitRateLimitScope,
  checkPrepkitRateLimit,
} from "@/server/prepkit/rate-limits";

import {
  type Context,
  createTRPCRouter,
  featureOffTrpcError,
  protectedProcedure,
} from "../init";

/**
 * `account.*` — the member area (prompt 37): dashboard reads, profile and
 * preferences, data export, and account deletion. The member id and email
 * always come from the verified session; no input names a user or role.
 */

type AuthedContext = Context & {
  session: { user: { id: string; email: string } };
};

async function limit(
  ctx: AuthedContext,
  scope: PrepkitRateLimitScope,
): Promise<void> {
  const res = await checkPrepkitRateLimit(scope, {
    ip: ctx.ip,
    subject: ctx.session.user.id,
  });
  if (!res.ok) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: ctx.t("tooManyRequests"),
    });
  }
}

function parse<T extends z.ZodTypeAny>(
  ctx: Context,
  schema: T,
  value: unknown,
): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: ctx.t("accountValidation"),
    });
  }
  return result.data;
}

async function safely<T>(ctx: Context, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    if (error instanceof FeatureOffError) throw featureOffTrpcError(ctx);
    if (error instanceof AccountError) {
      throw new TRPCError({ code: error.code, message: ctx.t(error.key) });
    }
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: ctx.t("internal"),
    });
  }
}

const savedInput = z
  .object({
    targetType: z.enum(FAVORITE_TARGET_TYPES).optional(),
    page: z.number().int().min(1).max(1000).default(1),
  })
  .strict();

/** Only the settings being changed; an absent one keeps its value. */
const notificationInput = z
  .object({
    drillReminders: z.enum(DRILL_REMINDER_SETTINGS).optional(),
    policyAlerts: z.enum(POLICY_ALERT_SETTINGS).optional(),
    lifecycleEmails: z.boolean().optional(),
    drillDailyCap: z
      .number()
      .int()
      .min(DRILL_DAILY_CAP.min)
      .max(DRILL_DAILY_CAP.max)
      .optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

const read = protectedProcedure.input(z.unknown().optional());
const write = protectedProcedure.input(z.unknown());

export const accountRouter = createTRPCRouter({
  /** Dashboard: newest saved items, progress, and recent practice. */
  overview: protectedProcedure.query(({ ctx }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.account.read");
      const userId = ctx.session.user.id;
      const [saved, totals, progress, interviews] = await Promise.all([
        listSavedItems(ctx.db, userId, {
          limit: DASHBOARD_RECENT_LIMIT,
          offset: 0,
        }),
        savedTotals(ctx.db, userId),
        progressSummaries(ctx.db, userId),
        recentInterviews(ctx.db, userId, DASHBOARD_RECENT_LIMIT),
      ]);
      return { saved: saved.items, totals, progress, interviews };
    }),
  ),

  /** Prompt 67: the switchable dashboard blocks of the session member. */
  valueBlocks: protectedProcedure.query(({ ctx }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.account.read");
      return valueBlocks(ctx.db, ctx.session.user.id);
    }),
  ),

  /** One page of saved items, newest first, optionally of one type. */
  saved: read.query(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.account.read");
      const data = parse(ctx, savedInput, input ?? {});
      const userId = ctx.session.user.id;
      const [page, totals] = await Promise.all([
        listSavedItems(ctx.db, userId, {
          targetType: data.targetType,
          limit: SAVED_PAGE_SIZE,
          offset: (data.page - 1) * SAVED_PAGE_SIZE,
        }),
        savedTotals(ctx.db, userId),
      ]);
      return { ...page, totals, page: data.page };
    }),
  ),

  /**
   * Prompt 61 P2.11: one keyset page of the member's practice sessions.
   */
  interviewHistory: read.query(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.account.read");
      return interviewHistory(
        ctx.db,
        ctx.session.user.id,
        parse(ctx, interviewHistoryInput, input ?? {}),
      );
    }),
  ),

  /** Rubric trends, plus the skill profile while the weakness loop is on. */
  interviewTrends: protectedProcedure.query(({ ctx }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.account.read");
      const userId = ctx.session.user.id;
      return {
        groups: await interviewTrends(ctx.db, userId),
        ...(featureFlags().weaknessLoop
          ? { profile: await skillProfile(ctx.db, userId) }
          : {}),
      };
    }),
  ),

  /** Every roadmap the member has progress on. */
  progress: protectedProcedure.query(({ ctx }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.account.read");
      return progressSummaries(ctx.db, ctx.session.user.id);
    }),
  ),

  /** Name, email, and preferences. The role is not editable here. */
  profile: protectedProcedure.query(({ ctx }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.account.read");
      return readAccountProfile(ctx.db, ctx.session.user.id);
    }),
  ),

  updateProfile: write.mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.account.write");
      return updateAccountProfile(
        ctx.db,
        ctx.session.user.id,
        parse(ctx, accountProfileInput, input),
      );
    }),
  ),

  updatePreferences: write.mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.account.write");
      return updateAccountPreferences(
        ctx.db,
        ctx.session.user.id,
        parse(ctx, accountPreferencesInput, input),
      );
    }),
  ),

  /** Prompt 62 P1-1: the header language menu; other preferences stay. */
  updateLocale: write.mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.account.write");
      return updateAccountLocale(
        ctx.db,
        ctx.session.user.id,
        parse(ctx, accountLocaleInput, input),
      );
    }),
  ),

  /** Prompt 67: reminder, alert and lifecycle email settings. */
  notifications: protectedProcedure.query(({ ctx }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.account.read");
      return readNotificationPreferences(ctx.db, ctx.session.user.id);
    }),
  ),

  /**
   * Turning a setting off always works. Turning one on needs its feature to
   * be switched on.
   */
  updateNotifications: write.mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.account.write");
      const data = parse(ctx, notificationInput, input);
      const userId = ctx.session.user.id;
      if (data.drillReminders && data.drillReminders !== "off")
        requireFeature("weaknessLoop");
      if (data.policyAlerts && data.policyAlerts !== "off")
        requireFeature("changeAlerts");
      if (data.lifecycleEmails) requireFeature("weaknessLoop");
      return updateNotificationPreferences(ctx.db, userId, data);
    }),
  ),

  /** A JSON copy of the member's data. Contains no provider key. */
  exportData: write.mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.account.export");
      const data = parse(ctx, accountExportInput, input);
      return exportAccountData(ctx.db, ctx.session.user.id, data.requestId);
    }),
  ),

  /** Permanently delete the session member's account. */
  deleteAccount: write.mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      await limit(ctx, "prepkit.account.delete");
      return deleteAccount(
        ctx.db,
        ctx.session.user.id,
        ctx.session.user.email,
        parse(ctx, accountDeleteInput, input),
      );
    }),
  ),
});
