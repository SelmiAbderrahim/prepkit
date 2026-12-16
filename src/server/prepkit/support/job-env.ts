import "server-only";
import { z } from "zod";
const configuration = z
  .object({
    DATABASE_URL: z.string().url(),
    NEXT_PUBLIC_APP_URL: z.string().url(),
    APP_URL: z.string().url().optional(),
    RESEND_API_KEY: z.string().min(8),
    SUPPORT_FROM_EMAIL: z.string().regex(/^[^\r\n]+<[^<>\s]+@[^<>\s]+>$/),
    SUPPORT_INBOX_EMAIL: z.string().email(),
    RESEND_WEBHOOK_SECRET: z.string().min(16).optional(),
    SUPPORT_INBOUND_ENABLED: z.enum(["true", "false"]).default("false"),
  })
  .superRefine((value, ctx) => {
    if (
      value.SUPPORT_INBOUND_ENABLED === "true" &&
      !value.RESEND_WEBHOOK_SECRET
    )
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "configuration" });
    if (value.APP_URL) {
      try {
        if (
          new URL(value.APP_URL).origin !==
          new URL(value.NEXT_PUBLIC_APP_URL).origin
        )
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "configuration",
          });
      } catch {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "configuration" });
      }
    }
  });
/** The job intentionally excludes unrelated web secrets, but fails on bad support config. */
export function validateSupportJobEnv(value: unknown) {
  const result = configuration.safeParse(value);
  if (!result.success)
    throw new Error("Support maintenance configuration is incomplete");
  return result.data;
}
