import { z } from "zod";

import { listingAttribution, listingSlug } from "./listings";

export const ALLOWS_AI_VALUES = [
  "yes",
  "some_rounds",
  "no",
  "unknown",
] as const;
export const VERIFICATION_STATUSES = [
  "verified",
  "secondhand",
  "unverified",
] as const;
export const COMPANY_STATUSES = ["pending", "approved", "retired"] as const;
export const QUESTION_STATUSES = ["pending", "approved", "retired"] as const;
export const QUESTION_LISTS = ["blind_75", "grind_75", "neetcode_150"] as const;
export const POLICY_DISCLOSURE_KEY =
  "prepkit.companies.policy.confirmWithRecruiter" as const;
export const DEFAULT_POLICY_STALE_DAYS = 90;

const safeUrl = z
  .string()
  .url()
  .max(2048)
  .refine((value) => {
    // z.url() has already established that this is URL-constructor safe.
    const parsed = new URL(value);
    return (
      ["https:", "http:"].includes(parsed.protocol) &&
      !parsed.username &&
      !parsed.password
    );
  });
const isoDate = z.string().date();

export const interviewRound = z
  .object({
    name: z.string().trim().min(1).max(120),
    format: z.string().trim().min(1).max(200),
    durationMinutes: z.number().int().min(1).max(1440).nullable(),
    allowsAI: z.enum(ALLOWS_AI_VALUES),
    notes: z.string().trim().max(1000),
    // Per-stage citation (3x prompt 02). Absent or null means the stage has
    // no stage-specific source yet; readers fall back to the company-level
    // policy evidence and never invent a citation.
    sourceUrl: safeUrl.nullable().optional(),
    sourcePublishedAt: isoDate.nullable().optional(),
    evidenceStatus: z
      .enum(["verified_primary", "verified_corroborated", "unverified"])
      .optional(),
    verifiedAt: isoDate.optional(),
    roleScope: z.string().trim().max(500).optional(),
    regionScope: z.string().trim().max(500).optional(),
  })
  .strict();

export const salaryEntry = z
  .object({
    role: z.string().trim().min(1).max(160),
    region: z.string().trim().min(1).max(120),
    currency: z.string().regex(/^[A-Z]{3}$/),
    minMinor: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    maxMinor: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    sourceUrl: safeUrl,
    sourcePublishedAt: isoDate,
  })
  .strict()
  .refine((entry) => entry.maxMinor >= entry.minMinor);

export const logoReference = z
  .object({
    url: safeUrl,
    licenseNote: z.string().trim().min(1).max(500),
  })
  .strict();

export const companyData = z
  .object({
    slug: listingSlug,
    name: z.string().trim().min(1).max(160),
    logo: logoReference.nullable(),
    interviewProcess: z.array(interviewRound).max(30),
    allowsAI: z.enum(ALLOWS_AI_VALUES),
    aiPolicyNotes: z.string().trim().min(1).max(4000),
    sourceUrl: safeUrl,
    sourcePublishedAt: isoDate,
    verifiedAt: isoDate,
    verifiedBy: z.string().uuid(),
    verificationStatus: z.enum(VERIFICATION_STATUSES),
    policyStaleDays: z
      .number()
      .int()
      .min(1)
      .max(365)
      .default(DEFAULT_POLICY_STALE_DAYS),
    salaries: z.array(salaryEntry).max(100),
    status: z.enum(COMPANY_STATUSES),
  })
  .strict()
  .superRefine((value, ctx) => {
    for (const [index, round] of value.interviewProcess.entries()) {
      if (round.sourcePublishedAt && !round.sourceUrl)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["interviewProcess", index, "sourceUrl"],
          message: "A stage citation date needs its source URL",
        });
    }
    if (value.verificationStatus === "unverified" && value.allowsAI === "yes") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Unverified policy cannot allow AI",
      });
    }
  });
export type CompanyData = z.infer<typeof companyData>;

export const questionData = z
  .object({
    slug: listingSlug,
    title: z.string().trim().min(1).max(240),
    body: z.string().trim().min(1).max(10_000).nullable(),
    topicId: z.string().min(1).max(80),
    patternId: z.string().min(1).max(80),
    difficulty: z.string().min(1).max(80),
    externalUrl: safeUrl,
    source: z.string().trim().min(1).max(200),
    license: z.string().min(1).max(80),
    sourceRepo: z.string().min(1).max(80),
    sourceCommit: z
      .string()
      .regex(/^[a-f0-9]{40}$/)
      .nullable(),
    lastSynced: z.string().datetime({ offset: true }).nullable(),
    attribution: listingAttribution,
    listMemberships: z
      .array(z.enum(QUESTION_LISTS))
      .max(3)
      .transform((v) => [...new Set(v)].sort()),
    status: z.enum(QUESTION_STATUSES),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.sourceRepo !== "neetcode-io") return;
    if (value.body !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["body"],
        message: "NeetCode is link-only",
      });
    }
    if (new URL(value.externalUrl).hostname.endsWith("neetcode.io")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["externalUrl"],
        message: "Link to the original problem, not a NeetCode solution",
      });
    }
  });
export type QuestionData = z.infer<typeof questionData>;

export function isPolicyStale(
  verifiedAt: Date | string,
  staleDays: number,
  now = new Date(),
) {
  const verified = new Date(verifiedAt).getTime();
  return (
    !Number.isFinite(verified) ||
    now.getTime() >= verified + staleDays * 86_400_000
  );
}

export const editorialMutation = z
  .object({
    idempotencyKey: z.string().min(8).max(128),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();
