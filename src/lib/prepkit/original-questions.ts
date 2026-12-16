import taxonomy from "@/lib/prepkit/fixtures/taxonomy.json";
import {
  AI_ENGINEERING_DIMENSIONS,
  CORE_DIMENSIONS,
} from "@/lib/prepkit/rubric";
import { locales } from "@/lib/seo/site";
import { z } from "zod";

/**
 * PrepKit original practice questions (content-depth program, 2026-12-09).
 *
 * These are questions written by PrepKit editors. They are not references to
 * an external problem, carry no `sourceRepo`, and are never linked to a
 * company: a page must never present one as "asked at" an employer. Every
 * public surface labels them as PrepKit-written practice material.
 */
export const ORIGINAL_QUESTION_KINDS = [
  "concept",
  "coding",
  "system_design",
  "behavioral",
  "language",
] as const;
export type OriginalQuestionKind = (typeof ORIGINAL_QUESTION_KINDS)[number];

export const ORIGINAL_QUESTION_DIFFICULTIES = [
  "easy",
  "medium",
  "hard",
] as const;

/** Prompt 67 A.3: the level a question is pitched at, when it has one. */
export const ORIGINAL_QUESTION_SENIORITIES = [
  "junior",
  "mid",
  "senior",
] as const;
export type OriginalQuestionSeniority =
  (typeof ORIGINAL_QUESTION_SENIORITIES)[number];
/**
 * Rubric dimensions a question is meant to probe: the core four and the
 * AI-engineering extension. Job-scoped and AI-round dimensions belong to a
 * job or a round, not to a bank question.
 */
export const ORIGINAL_QUESTION_DIMENSIONS = [
  ...CORE_DIMENSIONS,
  ...AI_ENGINEERING_DIMENSIONS,
] as const;

/**
 * Content license for PrepKit-written practice questions. Recorded as a
 * human-review item: the operator confirms the final license before launch.
 */
export const ORIGINAL_QUESTION_LICENSE = "prepkit-original" as const;

const topicIds = taxonomy.topics.map((topic) =>
  typeof topic === "string" ? topic : (topic as { id: string }).id,
);
const roleIds = taxonomy.roles.map((role) =>
  typeof role === "string" ? role : (role as { id: string }).id,
);
const languageIds = taxonomy.languages.map((language) =>
  typeof language === "string" ? language : (language as { id: string }).id,
);
export const ORIGINAL_QUESTION_PATTERNS = [
  "arrays",
  "binary-search",
  "dynamic-programming",
  "graphs",
  "sliding-window",
  "system-design",
  "trees",
  "two-pointers",
  ...taxonomy.additionalQuestionPatterns.map((pattern) =>
    typeof pattern === "string" ? pattern : (pattern as { id: string }).id,
  ),
] as const;

const slug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(120);
const line = (max: number) => z.string().trim().min(8).max(max);

export const originalQuestionCopy = z
  .object({
    title: z.string().trim().min(8).max(160),
    /** The question as a candidate would hear it. No solution in the prompt. */
    prompt: z.string().trim().min(40).max(1200),
    /** Progressive nudges, least revealing first. */
    hints: z.array(line(300)).min(2).max(4),
    /** What a strong answer covers, as points, not a scripted answer. */
    goodAnswerOutline: z.array(line(400)).min(3).max(6),
    pitfalls: z.array(line(300)).min(2).max(4),
    followUps: z.array(line(300)).min(1).max(3),
  })
  .strict();
export type OriginalQuestionCopy = z.infer<typeof originalQuestionCopy>;

export const originalQuestion = z
  .object({
    slug,
    kind: z.enum(ORIGINAL_QUESTION_KINDS),
    topicId: z.string().refine((id) => topicIds.includes(id), "Unknown topic"),
    patternId: z
      .string()
      .refine(
        (id) => (ORIGINAL_QUESTION_PATTERNS as readonly string[]).includes(id),
        "Unknown pattern",
      )
      .nullable(),
    languageId: z
      .string()
      .refine((id) => languageIds.includes(id), "Unknown language")
      .nullable(),
    roleIds: z
      .array(z.string().refine((id) => roleIds.includes(id), "Unknown role"))
      .max(6)
      .refine((ids) => new Set(ids).size === ids.length),
    /** PrepKit's own estimate, labeled as such on the page. */
    difficulty: z.enum(ORIGINAL_QUESTION_DIFFICULTIES),
    /** Prompt 67 A.3: optional; questions written before it have none. */
    seniority: z.enum(ORIGINAL_QUESTION_SENIORITIES).optional(),
    /** Prompt 67 A.3: up to three dimensions, the first is the main one. */
    rubricDimensions: z
      .array(z.enum(ORIGINAL_QUESTION_DIMENSIONS))
      .min(1)
      .max(3)
      .refine((ids) => new Set(ids).size === ids.length, "Duplicate dimension")
      .optional(),
    /**
     * Optional code shown with the prompt. Locale-independent and always
     * rendered LTR. Must be PrepKit-written, never copied from a source.
     */
    snippet: z
      .object({
        language: z.string().refine((id) => languageIds.includes(id)),
        code: z.string().min(1).max(1500),
      })
      .strict()
      .nullable(),
    copies: z
      .record(originalQuestionCopy)
      .refine(
        (value) =>
          Object.keys(value).length === locales.length &&
          locales.every((locale) => value[locale]),
        "Copy must exist in all eight locales",
      ),
    reviewedAt: z.string().datetime(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.kind === "language" && value.languageId === null)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["languageId"],
        message: "A language question names its language",
      });
  });
export type OriginalQuestion = z.infer<typeof originalQuestion>;

/** One seed file per authoring batch under `data/prepkit-seed/original-questions/`. */
export const originalQuestionFile = z
  .object({
    version: z.literal(1),
    batch: slug,
    questions: z.array(originalQuestion).min(1),
  })
  .strict();
export type OriginalQuestionFile = z.infer<typeof originalQuestionFile>;
