import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { listingSearch, listingSlug } from "@/lib/prepkit/listings";
import { LISTING_TYPE_IDS } from "@/lib/prepkit/registries";
import { listingBySlug, searchListings } from "@/server/prepkit/listing-search";
import { ListingError } from "@/server/prepkit/listings";
import {
  MemberActionError,
  setUpvote,
  upvoteState,
} from "@/server/prepkit/member-actions";
import { checkPrepkitRateLimit } from "@/server/prepkit/rate-limits";
import {
  type Context,
  createTRPCRouter,
  protectedProcedure,
  publicProcedure,
} from "../init";

/** Parse inside the localized boundary; do not expose raw Zod or SQL errors. */
function parse<T>(
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  input: unknown,
  ctx: Context,
): T {
  const result = schema.safeParse(input);
  if (!result.success)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: ctx.t("listingValidation"),
    });
  return result.data;
}
async function safely<T>(ctx: Context, action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof TRPCError) throw error;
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
    if (error instanceof ListingError) {
      const keys = {
        BAD_REQUEST: "listingValidation",
        NOT_FOUND: "listingNotFound",
        FORBIDDEN: "listingForbidden",
        CONFLICT: "listingConflict",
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
const upvoteProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  const allowed = await checkPrepkitRateLimit("prepkit.members.upvote", {
    ip: ctx.ip,
    subject: ctx.session.user.id,
  });
  if (!allowed.ok)
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: ctx.t("memberActionRateLimit"),
    });
  return next({ ctx });
});
const unknownInput = z.unknown();
export const listingsRouter = createTRPCRouter({
  search: publicProcedure
    .input(unknownInput)
    .query(({ ctx, input }) =>
      safely(ctx, () =>
        searchListings(ctx.db, parse(listingSearch, input ?? {}, ctx)),
      ),
    ),
  detail: publicProcedure
    .input(unknownInput)
    .query(({ ctx, input }) =>
      safely(ctx, () =>
        listingBySlug(
          ctx.db,
          parse(z.object({ slug: listingSlug }).strict(), input, ctx).slug,
        ),
      ),
    ),
  related: publicProcedure.input(unknownInput).query(({ ctx, input }) =>
    safely(ctx, async () => {
      const data = parse(
        z
          .object({
            slug: listingSlug,
            limit: z.number().int().min(1).max(20).default(6),
          })
          .strict(),
        input,
        ctx,
      );
      const listing = await listingBySlug(ctx.db, data.slug);
      return searchListings(
        ctx.db,
        { query: "", limit: data.limit },
        listing.id,
      );
    }),
  ),
  byCategory: publicProcedure.input(unknownInput).query(({ ctx, input }) =>
    safely(ctx, () => {
      const data = parse(
        listingSearch.extend({
          category: listingSlug.transform((value) => [value]),
        }),
        input,
        ctx,
      );
      return searchListings(ctx.db, data);
    }),
  ),
  byType: publicProcedure.input(unknownInput).query(({ ctx, input }) =>
    safely(ctx, () => {
      const data = parse(
        listingSearch.extend({
          type: z.enum(LISTING_TYPE_IDS).transform((value) => [value]),
        }),
        input,
        ctx,
      );
      return searchListings(ctx.db, data);
    }),
  ),
  /** The session member's vote and the public count for one listing. */
  upvoteState: protectedProcedure
    .input(unknownInput)
    .query(({ ctx, input }) =>
      safely(ctx, () =>
        upvoteState(
          ctx.db,
          ctx.session.user.id,
          parse(z.object({ listingId: z.string().uuid() }).strict(), input, ctx)
            .listingId,
        ),
      ),
    ),
  /** Explicit desired state; a retry cannot count twice. */
  setUpvote: upvoteProcedure
    .input(unknownInput)
    .mutation(({ ctx, input }) =>
      safely(ctx, () =>
        setUpvote(
          ctx.db,
          ctx.session.user.id,
          parse(
            z
              .object({ listingId: z.string().uuid(), upvoted: z.boolean() })
              .strict(),
            input,
            ctx,
          ),
        ),
      ),
    ),
});
