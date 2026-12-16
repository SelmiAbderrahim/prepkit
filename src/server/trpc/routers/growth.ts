import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { verifyBotToken } from "@/lib/bot-defense";
import {
  newsletterPreferencesInput,
  newsletterSubscribeInput,
  newsletterTokenInput,
} from "@/lib/prepkit/growth";
import {
  type GrowthRateLimitScope,
  checkGrowthRateLimit,
} from "@/server/prepkit/growth-rate-limits";
import {
  NewsletterError,
  confirmNewsletter,
  hashNewsletterEmail,
  newsletterManageState,
  subscribeToNewsletter,
  unsubscribeNewsletter,
  updateNewsletterPreferences,
} from "@/server/prepkit/newsletter";
import { hashNewsletterToken } from "@/server/prepkit/newsletter-tokens";

import { type Context, createTRPCRouter, publicProcedure } from "../init";

/**
 * Prompt 41: newsletter double opt-in, preferences and unsubscribe.
 * Every procedure is rate-limited by IP and by a hashed subject.
 */

const unknownInput = z.unknown();

function parse<T>(
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  input: unknown,
  ctx: Context,
  key: "newsletterValidation" | "growthValidation" = "newsletterValidation",
): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new TRPCError({ code: "BAD_REQUEST", message: ctx.t(key) });
  }
  return parsed.data;
}

async function limit(
  ctx: Context,
  scope: GrowthRateLimitScope,
  subject: string | null,
) {
  const result = await checkGrowthRateLimit(scope, { ip: ctx.ip, subject });
  if (!result.ok) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: ctx.t("newsletterRateLimit"),
    });
  }
}

async function safely<T>(ctx: Context, action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    if (error instanceof NewsletterError) {
      throw new TRPCError({
        code: error.code,
        message: ctx.t(
          error.code === "NOT_FOUND"
            ? "newsletterLinkInvalid"
            : "newsletterInactive",
        ),
      });
    }
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: ctx.t("internal"),
    });
  }
}

export const growthRouter = createTRPCRouter({
  subscribe: publicProcedure.input(unknownInput).mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      const data = parse(newsletterSubscribeInput, input, ctx);
      await limit(
        ctx,
        "prepkit.newsletter.subscribe",
        hashNewsletterEmail(data.email),
      );
      const bot = await verifyBotToken(data.botToken, {
        remoteip: ctx.ip ?? undefined,
      });
      if (!bot.ok) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: ctx.t("submissionBotDefense"),
        });
      }
      return subscribeToNewsletter(ctx.db, {
        email: data.email,
        locale: data.locale,
        source: data.surface,
        userId: ctx.session?.user?.id ?? null,
      });
    }),
  ),
  confirm: publicProcedure.input(unknownInput).mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      const data = parse(newsletterTokenInput, input, ctx);
      await limit(
        ctx,
        "prepkit.newsletter.manage",
        hashNewsletterToken(data.token),
      );
      return confirmNewsletter(ctx.db, data.token);
    }),
  ),
  manage: publicProcedure.input(unknownInput).query(({ ctx, input }) =>
    safely(ctx, async () => {
      const data = parse(newsletterTokenInput, input, ctx);
      await limit(
        ctx,
        "prepkit.newsletter.manage",
        hashNewsletterToken(data.token),
      );
      return newsletterManageState(ctx.db, data.token);
    }),
  ),
  updatePreferences: publicProcedure
    .input(unknownInput)
    .mutation(({ ctx, input }) =>
      safely(ctx, async () => {
        const data = parse(newsletterPreferencesInput, input, ctx);
        await limit(
          ctx,
          "prepkit.newsletter.manage",
          hashNewsletterToken(data.token),
        );
        return updateNewsletterPreferences(ctx.db, data);
      }),
    ),
  unsubscribe: publicProcedure.input(unknownInput).mutation(({ ctx, input }) =>
    safely(ctx, async () => {
      const data = parse(newsletterTokenInput, input, ctx);
      await limit(
        ctx,
        "prepkit.newsletter.manage",
        hashNewsletterToken(data.token),
      );
      return unsubscribeNewsletter(ctx.db, data.token);
    }),
  ),
});
