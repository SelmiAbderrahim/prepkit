import { FAVORITE_TARGET_TYPES, guestState } from "@/lib/prepkit/roadmaps";
import { EditorialError } from "@/server/prepkit/company-questions";
import { favoriteState } from "@/server/prepkit/member-actions";
import {
  RoadmapError,
  listFavorites,
  listMemberRoadmapListings,
  mergeGuestState,
  readProgress,
  roadmapBySlug,
  roadmapIndex,
  searchRoadmaps,
  setFavorite,
  setMemberRoadmapListing,
  setNodeComplete as setRoadmapNodeComplete,
} from "@/server/prepkit/roadmaps";
import {
  createTRPCRouter,
  protectedProcedure,
  publicProcedure,
} from "@/server/trpc/init";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

const unknownInput = z.unknown().optional();
const uuid = z.string().uuid();
const requestId = z.string().trim().min(8).max(120);

function parse<T extends z.ZodTypeAny>(
  schema: T,
  value: unknown,
  message: string,
): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new TRPCError({ code: "BAD_REQUEST", message });
  return result.data;
}

async function safely<T>(
  ctx: { t: (key: never) => string },
  work: () => Promise<T>,
) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof RoadmapError) {
      const key = {
        BAD_REQUEST: "roadmapValidation",
        NOT_FOUND: "roadmapNotFound",
        CONFLICT: "roadmapConflict",
      }[error.code];
      throw new TRPCError({
        code: error.code,
        message: ctx.t(key as never),
      });
    }
    if (error instanceof EditorialError) {
      const key = {
        BAD_REQUEST: "roadmapValidation",
        FORBIDDEN: "editorialForbidden",
        NOT_FOUND: "roadmapNotFound",
        CONFLICT: "roadmapConflict",
      }[error.code];
      throw new TRPCError({ code: error.code, message: ctx.t(key as never) });
    }
    if (error instanceof TRPCError) throw error;
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: ctx.t("internal" as never),
      cause: error,
    });
  }
}

export const roadmapsRouter = createTRPCRouter({
  bySlug: publicProcedure
    .input(unknownInput)
    .query(({ ctx, input }) =>
      safely(ctx, () =>
        roadmapBySlug(
          ctx.db,
          parse(
            z.object({ slug: z.string().min(1).max(80) }).strict(),
            input,
            ctx.t("roadmapValidation"),
          ).slug,
        ),
      ),
    ),
  index: publicProcedure.input(unknownInput).query(({ ctx, input }) =>
    safely(ctx, () => {
      const data = parse(
        z
          .object({
            roleId: z.string().min(1).max(80).optional(),
            topicId: z.string().min(1).max(80).optional(),
            limit: z.number().int().min(1).max(100).default(50),
          })
          .strict(),
        input ?? {},
        ctx.t("roadmapValidation"),
      );
      return roadmapIndex(ctx.db, { ...data, limit: data.limit });
    }),
  ),
  /** Prompt 61 P1.6: roadmap entity-kind search, separate from listings. */
  search: publicProcedure.input(unknownInput).query(({ ctx, input }) =>
    safely(ctx, () => {
      const data = parse(
        z
          .object({
            query: z.string().trim().max(160).default(""),
            roleId: z.string().min(1).max(80).optional(),
            topicId: z.string().min(1).max(80).optional(),
            limit: z.number().int().min(1).max(100).default(100),
          })
          .strict(),
        input ?? {},
        ctx.t("roadmapValidation"),
      );
      return searchRoadmaps(ctx.db, { ...data, limit: data.limit });
    }),
  ),
  toggleFavorite: protectedProcedure
    .input(unknownInput)
    .mutation(({ ctx, input }) =>
      safely(ctx, () => {
        const data = parse(
          z
            .object({
              targetType: z.enum(FAVORITE_TARGET_TYPES),
              targetId: uuid,
              favorite: z.boolean(),
            })
            .strict(),
          input,
          ctx.t("roadmapValidation"),
        );
        return setFavorite(ctx.db, ctx.session.user.id, data);
      }),
    ),
  /** Whether the session member saved one item; drives the detail toggle. */
  favoriteState: protectedProcedure
    .input(unknownInput)
    .query(({ ctx, input }) =>
      safely(ctx, () =>
        favoriteState(
          ctx.db,
          ctx.session.user.id,
          parse(
            z
              .object({
                targetType: z.enum(FAVORITE_TARGET_TYPES),
                targetId: uuid,
              })
              .strict(),
            input,
            ctx.t("roadmapValidation"),
          ),
        ),
      ),
    ),
  favorites: protectedProcedure.input(unknownInput).query(({ ctx, input }) =>
    safely(ctx, () => {
      const data = parse(
        z
          .object({
            targetType: z.enum(FAVORITE_TARGET_TYPES),
            limit: z.number().int().min(1).max(100).default(20),
            cursor: z
              .object({ createdAt: z.string().datetime(), targetId: uuid })
              .strict()
              .optional(),
          })
          .strict(),
        input,
        ctx.t("roadmapValidation"),
      );
      return listFavorites(ctx.db, ctx.session.user.id, {
        ...data,
        limit: data.limit,
      });
    }),
  ),
  setNodeComplete: protectedProcedure
    .input(unknownInput)
    .mutation(async ({ ctx, input }) => {
      return safely(ctx, () =>
        setRoadmapNodeComplete(
          ctx.db,
          ctx.session.user.id,
          parse(
            z
              .object({
                roadmapId: uuid,
                nodeId: uuid,
                completed: z.boolean(),
                expectedVersion: z.number().int().min(0),
                requestId,
              })
              .strict(),
            input,
            ctx.t("roadmapValidation"),
          ),
        ),
      );
    }),
  /** Prompt 61 P3.12: the member's own resources added to roadmaps. */
  memberListings: protectedProcedure
    .input(unknownInput)
    .query(({ ctx, input }) =>
      safely(ctx, () =>
        listMemberRoadmapListings(
          ctx.db,
          ctx.session.user.id,
          parse(
            z
              .object({
                roadmapId: uuid.optional(),
                listingId: uuid.optional(),
              })
              .strict(),
            input ?? {},
            ctx.t("roadmapValidation"),
          ),
        ),
      ),
    ),
  setMemberListing: protectedProcedure
    .input(unknownInput)
    .mutation(({ ctx, input }) =>
      safely(ctx, () =>
        setMemberRoadmapListing(
          ctx.db,
          ctx.session.user.id,
          parse(
            z
              .object({
                roadmapId: uuid,
                listingId: uuid,
                added: z.boolean(),
              })
              .strict(),
            input,
            ctx.t("roadmapValidation"),
          ),
        ),
      ),
    ),
  progress: protectedProcedure.input(unknownInput).query(({ ctx, input }) =>
    safely(ctx, () => {
      const data = parse(
        z.object({ roadmapId: uuid.optional() }).strict(),
        input ?? {},
        ctx.t("roadmapValidation"),
      );
      return readProgress(ctx.db, ctx.session.user.id, data.roadmapId);
    }),
  ),
  /** Prompt 64 P0-4: free tracking usage for the roadmap page banner. */
  mergeGuestState: protectedProcedure
    .input(unknownInput)
    .mutation(({ ctx, input }) =>
      safely(ctx, async () => {
        const data = parse(
          z.object({ requestId, state: guestState }).strict(),
          input,
          ctx.t("roadmapValidation"),
        );
        const result = await mergeGuestState(
          ctx.db,
          ctx.session.user.id,
          data.state,
          data.requestId,
        );
        return { ...result, message: ctx.t("guestMergeComplete") };
      }),
    ),
});
