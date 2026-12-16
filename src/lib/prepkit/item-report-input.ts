import { z } from "zod";

import { type Locale, locales } from "@/lib/i18n/config";

import {
  ITEM_REPORT_DETAILS_MAX,
  ITEM_REPORT_REASONS,
  ITEM_REPORT_TARGETS,
  reportDetailsRequired,
} from "./item-reports";

/** Strict `submissions.report` input (prompt 33), validated on the server. */
export const itemReportInput = z
  .object({
    targetType: z.enum(ITEM_REPORT_TARGETS),
    targetId: z.string().uuid(),
    reason: z.enum(ITEM_REPORT_REASONS),
    details: z.string().trim().max(ITEM_REPORT_DETAILS_MAX),
    locale: z.enum(locales as [Locale, ...Locale[]]),
    requestId: z.string().trim().min(8).max(120),
  })
  .strict()
  .superRefine((value, context) => {
    if (reportDetailsRequired(value.reason) && !value.details)
      context.addIssue({
        code: z.ZodIssueCode.too_small,
        minimum: 1,
        type: "string",
        inclusive: true,
        path: ["details"],
      });
  });
export type ItemReportInput = z.infer<typeof itemReportInput>;
