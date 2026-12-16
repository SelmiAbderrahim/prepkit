import { TRPCError } from "@trpc/server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { type ErrorKey, translateError } from "@/lib/i18n/errors";
import type { Context } from "./context";
import {
  PrepkitPracticeHint,
  createTRPCRouter,
  protectedProcedure,
  publicProcedure,
} from "./init";

const router = createTRPCRouter({
  publicProbe: publicProcedure.query(() => "public"),
  memberProbe: protectedProcedure.query(({ ctx }) => ctx.session.user.id),
  validatedProbe: publicProcedure
    .input(z.object({ value: z.string() }))
    .query(({ input }) => input.value),
  practiceLimitProbe: publicProcedure.query(() => {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      cause: new PrepkitPracticeHint(40, "2026-09-26T00:00:00.000Z"),
    });
  }),
});

function context(
  options: {
    locale?: "en" | "ar";
    userId?: string;
    expiresAt?: Date;
  } = {},
): Context {
  const locale = options.locale ?? "en";
  return {
    db: {} as Context["db"],
    session: options.userId
      ? ({
          user: { id: options.userId },
          session: {
            expiresAt:
              options.expiresAt ?? new Date("2099-01-01T00:00:00.000Z"),
          },
        } as Context["session"])
      : null,
    locale,
    t: (key: ErrorKey) => translateError(key, locale),
    ip: "203.0.113.20",
  };
}

async function httpCall(path: string, ctx: Context) {
  const response = await fetchRequestHandler({
    endpoint: "/api/test-trpc",
    req: new Request(`http://localhost/api/test-trpc/${path}`),
    router,
    createContext: async () => ctx,
  });
  return { response, body: await response.json() };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-25T12:00:00.000Z"));
});

afterEach(() => vi.useRealTimers());

describe("PrepKit tRPC procedure builders", () => {
  it("allows public access and authenticated non-expired members", async () => {
    await expect(router.createCaller(context()).publicProbe()).resolves.toBe(
      "public",
    );
    await expect(
      router.createCaller(context({ userId: "member-1" })).memberProbe(),
    ).resolves.toBe("member-1");
  });

  it("rejects missing and expired sessions with translated sign-in hints", async () => {
    for (const ctx of [
      context({ locale: "ar" }),
      context({
        locale: "ar",
        userId: "expired",
        expiresAt: new Date("2026-09-25T12:00:00.000Z"),
      }),
    ]) {
      const { response, body } = await httpCall("memberProbe", ctx);
      expect(response.status).toBe(401);
      expect(body.error.message).toBe("يجب تسجيل الدخول للقيام بهذا الإجراء.");
      expect(body.error.data.prepkitHint).toBe("SIGN_IN_REQUIRED");
    }
  });

  it("formats ordinary errors without a PrepKit hint", async () => {
    const invalid = await fetchRequestHandler({
      endpoint: "/api/test-trpc",
      req: new Request(
        "http://localhost/api/test-trpc/validatedProbe?input=%7B%22json%22%3A%7B%22value%22%3A1%7D%7D",
      ),
      router,
      createContext: async () => context(),
    });
    const invalidBody = await invalid.json();
    expect(invalid.status).toBe(400);
    expect(invalidBody.error.data.zodError.fieldErrors.value).toEqual([
      "Required",
    ]);
    expect(invalidBody.error.data).not.toHaveProperty("prepkitHint");
  });

  it("formats practice rate limits with a typed reset time", async () => {
    const limited = await httpCall("practiceLimitProbe", context());
    expect(limited.response.status).toBe(429);
    expect(limited.body.error.data).toMatchObject({
      prepkitHint: "RATE_LIMITED",
      prepkitLimit: {
        resource: "acceptedPracticeMessages",
        limit: 40,
        resetsAt: "2026-09-26T00:00:00.000Z",
      },
    });
  });
});
