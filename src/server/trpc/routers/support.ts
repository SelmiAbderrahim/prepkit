import type { ErrorKey } from "@/lib/i18n/errors";
import {
  supportCreate,
  supportPublicId,
  supportReply,
  supportRequest,
} from "@/lib/prepkit/support";
import { deliverSupportEmails } from "@/server/email/support";
import {
  type PrepkitRateLimitScope,
  checkPrepkitRateLimit,
} from "@/server/prepkit/rate-limits";
import {
  SupportError,
  createSupportTicket,
  getSupportTicket,
  listSupportTickets,
  replySupportTicket,
  resolveSupportTicket,
} from "@/server/prepkit/support/service";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { type Context, createTRPCRouter, protectedProcedure } from "../init";
const page = z.number().int().min(0).max(10000).default(0);
const detail = z.object({ publicId: supportPublicId });
function parse<T extends z.ZodTypeAny>(
  ctx: Context,
  schema: T,
  raw: unknown,
): z.output<T> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: ctx.t("supportValidation"),
    });
  return parsed.data;
}
async function safely<T>(ctx: Context, action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (e) {
    if (e instanceof TRPCError) throw e;
    if (e instanceof SupportError)
      throw new TRPCError({ code: e.code, message: ctx.t(e.key as ErrorKey) });
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: ctx.t("supportFailed"),
    });
  }
}
async function limit(ctx: Context, scope: PrepkitRateLimitScope) {
  const r = await checkPrepkitRateLimit(scope, {
    ip: ctx.ip,
    subject: ctx.session?.user.id ?? null,
  });
  if (!r.ok)
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: ctx.t("supportReplyLimit"),
    });
}
async function afterSaved<T extends { id: string; publicId: string }>(
  ctx: Context,
  action: () => Promise<T>,
) {
  const ticket = await safely(ctx, action);
  await deliverSupportEmails(ctx.db, { ticketId: ticket.id, limit: 2 }).catch(
    () => {
      console.warn("support_dispatch_failed", { ticketId: ticket.id });
    },
  );
  return { publicId: ticket.publicId };
}
export const supportRouter = createTRPCRouter({
  memberList: protectedProcedure
    .input(z.unknown())
    .query(({ ctx, input }) =>
      safely(ctx, () =>
        listSupportTickets(
          ctx.db,
          ctx.session.user.id,
          parse(ctx, z.object({ page }).default({ page: 0 }), input).page,
        ),
      ),
    ),
  memberDetail: protectedProcedure
    .input(z.unknown())
    .query(({ ctx, input }) =>
      safely(ctx, () =>
        getSupportTicket(
          ctx.db,
          ctx.session.user.id,
          parse(ctx, detail, input).publicId,
        ),
      ),
    ),
  create: protectedProcedure
    .input(z.unknown())
    .mutation(async ({ ctx, input }) => {
      const data = parse(ctx, supportCreate, input);
      await limit(ctx, "prepkit.support.write");
      return afterSaved(ctx, () =>
        createSupportTicket(ctx.db, ctx.session.user.id, data),
      );
    }),
  memberReply: protectedProcedure
    .input(z.unknown())
    .mutation(async ({ ctx, input }) => {
      const data = parse(ctx, supportReply, input);
      await limit(ctx, "prepkit.support.write");
      return afterSaved(ctx, () =>
        replySupportTicket(ctx.db, ctx.session.user.id, data),
      );
    }),
  resolve: protectedProcedure
    .input(z.unknown())
    .mutation(async ({ ctx, input }) => {
      const data = parse(
        ctx,
        supportRequest.extend({ publicId: supportPublicId }),
        input,
      );
      await limit(ctx, "prepkit.support.write");
      return safely(ctx, async () => {
        await resolveSupportTicket(ctx.db, ctx.session.user.id, data);
        return { publicId: data.publicId };
      });
    }),
});
