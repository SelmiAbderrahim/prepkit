import { TRPCError } from "@trpc/server";
import { z } from "zod";

import {
  FLASHCARD_MERGE_MAX,
  FLASHCARD_PROGRESS_MAX,
  FLASHCARD_REVIEW_COUNT_MAX,
  FLASHCARD_STATUSES,
} from "@/lib/prepkit/flashcards";
import {
  FlashcardError,
  flashcardProgressFor,
  markFlashcard,
  mergeGuestFlashcards,
} from "@/server/prepkit/flashcards";
import {
  type PrepkitRateLimitScope,
  checkPrepkitRateLimit,
} from "@/server/prepkit/rate-limits";

import { type Context, createTRPCRouter, protectedProcedure } from "../init";

/**
 * `flashcards.*` (prompt 68): a member's own flashcard marks on
 * PrepKit-written practice questions. Every procedure needs only a
 * signed-in session. Every read and
 * write is scoped to `ctx.session.user.id`; a slug names a question, never
 * another member's row. Nothing here logs a slug, a mark or a payload.
 */
type AuthedContext = Context & { session: { user: { id: string } } };

const slug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(120);
const requestId = z.string().trim().min(8).max(120);
const status = z.enum(FLASHCARD_STATUSES);
const iso = z
  .string()
  .datetime()
  .refine((value) => !Number.isNaN(Date.parse(value)));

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

function parse<T extends z.ZodTypeAny>(
  ctx: Context,
  schema: T,
  value: unknown,
): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: ctx.t("flashcardValidation"),
    });
  return result.data;
}

async function safely<T>(ctx: Context, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    if (error instanceof FlashcardError)
      throw new TRPCError({
        code: error.code,
        message: ctx.t(
          error.code === "NOT_FOUND"
            ? "flashcardNotFound"
            : error.code === "CONFLICT"
              ? "flashcardConflict"
              : "flashcardValidation",
        ),
      });
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: ctx.t("internal"),
    });
  }
}

export const flashcardsRouter = createTRPCRouter({
  /** The caller's own marks for up to 60 question slugs. */
  progress: protectedProcedure
    .input(z.unknown())
    .query(async ({ ctx, input }) => {
      await limit(ctx, "prepkit.flashcards.read");
      const data = parse(
        ctx,
        z.object({ slugs: z.array(slug).max(FLASHCARD_PROGRESS_MAX) }).strict(),
        input,
      );
      return safely(ctx, () =>
        flashcardProgressFor(ctx.db, ctx.session.user.id, data.slugs),
      );
    }),

  /** One "Got it" or "Review again", version-checked and replay-safe. */
  mark: protectedProcedure
    .input(z.unknown())
    .mutation(async ({ ctx, input }) => {
      await limit(ctx, "prepkit.flashcards.write");
      const data = parse(
        ctx,
        z
          .object({
            slug,
            status,
            expectedVersion: z.number().int().min(0).max(1_000_000),
            requestId,
          })
          .strict(),
        input,
      );
      return safely(ctx, () =>
        markFlashcard(ctx.db, ctx.session.user.id, data),
      );
    }),

  /** Marks kept in this browser, added to the account all or nothing. */
  mergeGuest: protectedProcedure
    .input(z.unknown())
    .mutation(async ({ ctx, input }) => {
      await limit(ctx, "prepkit.flashcards.write");
      const data = parse(
        ctx,
        z
          .object({
            requestId,
            entries: z
              .array(
                z
                  .object({
                    slug,
                    status,
                    reviewCount: z
                      .number()
                      .int()
                      .min(0)
                      .max(FLASHCARD_REVIEW_COUNT_MAX),
                    updatedAt: iso,
                  })
                  .strict(),
              )
              .max(FLASHCARD_MERGE_MAX),
          })
          .strict(),
        input,
      );
      return safely(ctx, () =>
        mergeGuestFlashcards(
          ctx.db,
          ctx.session.user.id,
          data.requestId,
          data.entries,
        ),
      );
    }),
});
