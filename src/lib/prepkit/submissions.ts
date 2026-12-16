import { z } from "zod";

import { type Locale, locales } from "@/lib/i18n/config";

import { LISTING_TYPE_IDS } from "./registries";

export const SUBMISSION_STATUSES = [
  "draft",
  "pending",
  "approved",
  "rejected",
  "needs_changes",
] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const SUBMISSION_KINDS = [
  "free_with_badge",
  "paid",
  "sponsored",
] as const;
export type SubmissionKind = (typeof SUBMISSION_KINDS)[number];

export const BADGE_STATUSES = [
  "not_required",
  "pending",
  "passed",
  "missing",
  "error",
] as const;
export type BadgeStatus = (typeof BADGE_STATUSES)[number];

export const SUBMISSION_TRANSITIONS: Record<
  SubmissionStatus,
  readonly SubmissionStatus[]
> = {
  draft: ["pending"],
  pending: ["approved", "rejected", "needs_changes"],
  approved: [],
  rejected: [],
  needs_changes: ["pending"],
};

export function canTransitionSubmission(
  from: SubmissionStatus,
  to: SubmissionStatus,
): boolean {
  return SUBMISSION_TRANSITIONS[from].includes(to);
}

const id = z.string().trim().min(1).max(80);
const ids = z
  .array(id)
  .max(30)
  .transform((values) => [...new Set(values)].sort());
const httpsUrl = z
  .string()
  .trim()
  .max(2048)
  .url()
  .refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  });

export const submissionProposal = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().min(1).max(2000),
    url: httpsUrl,
    publisherName: z.string().trim().min(1).max(200),
    type: z.enum(LISTING_TYPE_IDS),
    difficulty: id,
    priceModel: z.enum(["free", "freemium", "paid"]),
    priceMinor: z.number().int().min(0).max(2147483647).nullable(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .nullable(),
    disclosure: z.string().trim().min(1).max(500).nullable(),
    categories: ids,
    tags: ids,
    roles: ids,
    languages: ids,
    originalContentConfirmed: z.literal(true),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      (value.priceMinor === null) !== (value.currency === null) ||
      (value.priceModel === "free" &&
        value.priceMinor !== null &&
        value.priceMinor !== 0)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Invalid submission price",
      });
    }
  });
export type SubmissionProposal = z.infer<typeof submissionProposal>;

export const submissionCreate = z
  .object({
    proposal: submissionProposal,
    listingKind: z.enum(SUBMISSION_KINDS),
    email: z.string().trim().email().max(320).optional(),
    locale: z.enum(locales as [Locale, ...Locale[]]),
    botToken: z.string().max(4096).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.listingKind !== "free_with_badge" && !value.proposal.disclosure) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Commercial submissions require a disclosure",
      });
    }
  });

export const submissionResubmit = z
  .object({
    statusToken: z.string().min(32).max(256),
    proposal: submissionProposal,
    botToken: z.string().max(4096).optional(),
  })
  .strict();

const TRACKING_PARAMETERS = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "ref",
  "ref_src",
]);

/** Canonical form used only for equality and deduplication. */
export function normalizeSubmissionUrl(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new TypeError("Submission URL must be public HTTPS");
  }
  url.hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (
      key.toLowerCase().startsWith("utm_") ||
      TRACKING_PARAMETERS.has(key.toLowerCase())
    ) {
      url.searchParams.delete(key);
    }
  }
  url.searchParams.sort();
  url.pathname = url.pathname.replace(/\/{2,}/g, "/");
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "");
  return url.toString();
}

export function encodeSubmissionCursor(value: {
  createdAt: Date;
  id: string;
}): string {
  return Buffer.from(
    JSON.stringify({
      v: 1,
      createdAt: value.createdAt.toISOString(),
      id: value.id,
    }),
  ).toString("base64url");
}

export function decodeSubmissionCursor(value: string): {
  createdAt: Date;
  id: string;
} {
  const parsed = JSON.parse(
    Buffer.from(value, "base64url").toString("utf8"),
  ) as {
    v?: unknown;
    createdAt?: unknown;
    id?: unknown;
  };
  const createdAt = new Date(String(parsed.createdAt));
  if (
    parsed.v !== 1 ||
    Number.isNaN(createdAt.getTime()) ||
    typeof parsed.id !== "string" ||
    !z.string().uuid().safeParse(parsed.id).success
  ) {
    throw new TypeError("Invalid submission cursor");
  }
  return { createdAt, id: parsed.id };
}
