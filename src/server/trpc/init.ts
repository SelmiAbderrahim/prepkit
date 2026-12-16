import { TRPCError, initTRPC } from "@trpc/server";
import { ZodError } from "zod";

import type { PrepkitFeature } from "@/lib/prepkit/features";
import { FeatureOffError, requireFeature } from "@/server/prepkit/feature-gate";

import type { Context } from "./context";

/**
 * Machine-readable next step attached to an auth or rate-limit error. The
 * error formatter exposes it as `data.prepkitHint` so the UI can offer
 * sign-in or a retry time without parsing the translated message.
 */
export class PrepkitSignInHint extends Error {
  constructor() {
    super("SIGN_IN_REQUIRED");
    this.name = "PrepkitSignInHint";
  }
}

export class PrepkitPracticeHint extends Error {
  constructor(
    readonly limit: number,
    readonly resetsAt: string,
  ) {
    super("RATE_LIMITED");
  }
}

const t = initTRPC.context<Context>().create({
  errorFormatter({ shape, error }) {
    return {
      ...shape,
      data: {
        ...shape.data,
        ...(error.cause instanceof PrepkitPracticeHint
          ? {
              prepkitHint: "RATE_LIMITED" as const,
              prepkitLimit: {
                resource: "acceptedPracticeMessages",
                limit: error.cause.limit,
                resetsAt: error.cause.resetsAt,
              },
            }
          : {}),
        zodError:
          error.cause instanceof ZodError ? error.cause.flatten() : null,
        ...(error.cause instanceof PrepkitSignInHint
          ? { prepkitHint: "SIGN_IN_REQUIRED" as const }
          : {}),
      },
    };
  },
});

export const createTRPCRouter = t.router;
export const publicProcedure = t.procedure;
export const createCallerFactory = t.createCallerFactory;

/**
 * Procedure that requires an authenticated session. Throw if `ctx.session`
 * is absent so every protected surface fails closed. The error message is
 * translated into the request locale via `ctx.t`.
 */
export const protectedProcedure = t.procedure.use(({ ctx, next }) => {
  // `ctx.session` is resolved server-side from the session cookie on every
  // request. Re-check its expiry too, so a stale session never passes.
  const expiresAt = ctx.session?.session?.expiresAt;
  const expired =
    expiresAt !== undefined && new Date(expiresAt).getTime() <= Date.now();
  if (!ctx.session?.user?.id || expired) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: ctx.t("unauthorized"),
      cause: new PrepkitSignInHint(),
    });
  }
  return next({ ctx: { ...ctx, session: ctx.session } });
});

/** The translated tRPC error for a switched-off feature. */
export function featureOffTrpcError(ctx: Context): TRPCError {
  return new TRPCError({ code: "NOT_FOUND", message: ctx.t("notFound") });
}

/** Member procedure of a switchable feature: NOT_FOUND while it is off. */
export function featureProcedure(feature: PrepkitFeature) {
  return protectedProcedure.use(({ ctx, next }) => {
    try {
      requireFeature(feature);
    } catch (error) {
      if (error instanceof FeatureOffError) throw featureOffTrpcError(ctx);
      throw error;
    }
    return next({ ctx });
  });
}

export type { Context };
