import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { ALLOWS_AI_VALUES } from "@/lib/prepkit/companies";
import { listingSlug } from "@/lib/prepkit/listings";
import {
  questionCatalogFilters,
  questionCatalogInput,
} from "@/lib/prepkit/question-modes";
import { type Locale, locales } from "@/lib/seo/site";
import {
  EditorialError,
  companiesByPolicy,
  companyBySlug,
  practiceQuestion,
  questionBySlug,
  questionCatalog,
  questionCatalogFacets,
  questionIndex,
  randomCatalogQuestion,
} from "@/server/prepkit/company-questions";
import { recentPracticeQuestionIds } from "@/server/prepkit/interview";
import { type Context, createTRPCRouter, publicProcedure } from "../init";

function parse<T>(
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  input: unknown,
  ctx: Context,
): T {
  const result = schema.safeParse(input);
  if (!result.success)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: ctx.t("editorialValidation"),
    });
  return result.data;
}
async function safely<T>(ctx: Context, task: () => Promise<T>) {
  try {
    return await task();
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    if (error instanceof EditorialError) {
      const keys = {
        BAD_REQUEST: "editorialValidation",
        FORBIDDEN: "editorialForbidden",
        NOT_FOUND: "editorialNotFound",
        CONFLICT: "editorialConflict",
      } as const;
      throw new TRPCError({
        code: error.code,
        message: ctx.t(keys[error.code]),
      });
    }
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: ctx.t("internal"),
    });
  }
}
const unknownInput = z.unknown();

export const companyQuestionsRouter = createTRPCRouter({
  companyBySlug: publicProcedure
    .input(unknownInput)
    .query(({ ctx, input }) =>
      safely(ctx, () =>
        companyBySlug(
          ctx.db,
          parse(z.object({ slug: listingSlug }).strict(), input, ctx).slug,
        ),
      ),
    ),
  companies: publicProcedure.input(unknownInput).query(({ ctx, input }) =>
    safely(ctx, () => {
      const data = parse(
        z
          .object({
            allowsAI: z.enum(ALLOWS_AI_VALUES).optional(),
            query: z.string().trim().max(160).default(""),
            limit: z.number().int().min(1).max(100).default(50),
          })
          .strict(),
        input ?? {},
        ctx,
      );
      return companiesByPolicy(ctx.db, data.allowsAI, data.query, data.limit);
    }),
  ),
  questionBySlug: publicProcedure
    .input(unknownInput)
    .query(({ ctx, input }) =>
      safely(ctx, () =>
        questionBySlug(
          ctx.db,
          parse(z.object({ slug: listingSlug }).strict(), input, ctx).slug,
        ),
      ),
    ),
  questionsByTopic: publicProcedure
    .input(unknownInput)
    .query(({ ctx, input }) =>
      safely(ctx, () =>
        questionIndex(
          ctx.db,
          parse(
            z
              .object({
                topicId: z.string().min(1).max(80),
                query: z.string().trim().max(160).optional(),
                limit: z.number().int().min(1).max(100).default(50),
              })
              .strict(),
            input,
            ctx,
          ),
        ),
      ),
    ),
  questionsByPattern: publicProcedure
    .input(unknownInput)
    .query(({ ctx, input }) =>
      safely(ctx, () =>
        questionIndex(
          ctx.db,
          parse(
            z
              .object({
                patternId: z.string().min(1).max(80),
                query: z.string().trim().max(160).optional(),
                limit: z.number().int().min(1).max(100).default(50),
              })
              .strict(),
            input,
            ctx,
          ),
        ),
      ),
    ),

  /**
   * Prompt 61 P2.3: the public question index. Approved questions only;
   * filters are validated against the topic/mode registry and the page is
   * bounded. Session-independent, so it is a cacheable directory read.
   */
  questionCatalog: publicProcedure
    .input(unknownInput)
    .query(({ ctx, input }) =>
      safely(ctx, () =>
        questionCatalog(ctx.db, parse(questionCatalogInput, input ?? {}, ctx)),
      ),
    ),
  questionFacets: publicProcedure.query(({ ctx }) =>
    safely(ctx, () => questionCatalogFacets(ctx.db)),
  ),
  /** `?question=<slug>` validation for the practice handoff. */
  practiceQuestion: publicProcedure
    .input(unknownInput)
    .query(({ ctx, input }) =>
      safely(ctx, () => {
        const data = parse(
          z
            .object({
              slug: listingSlug,
              // Prompt 64 P1-1: an original question's title language.
              locale: z.enum(locales as [Locale, ...Locale[]]).optional(),
            })
            .strict(),
          input,
          ctx,
        );
        return practiceQuestion(ctx.db, data.slug, data.locale ?? ctx.locale);
      }),
    ),
  /**
   * Random question for the current filters. A signed-in member skips the
   * catalog questions of their last 40 sessions; the result depends on the
   * session, so it is never a shared-cache read.
   */
  randomQuestion: publicProcedure.input(unknownInput).query(({ ctx, input }) =>
    safely(ctx, async () => {
      const filters = parse(questionCatalogFilters, input ?? {}, ctx);
      const userId = ctx.session?.user?.id;
      const expiresAt = ctx.session?.session?.expiresAt;
      const signedIn =
        Boolean(userId) &&
        (!expiresAt || new Date(expiresAt).getTime() > Date.now());
      const recent =
        signedIn && userId
          ? await recentPracticeQuestionIds(userId, ctx.db)
          : [];
      return randomCatalogQuestion(ctx.db, filters, recent);
    }),
  ),
});
