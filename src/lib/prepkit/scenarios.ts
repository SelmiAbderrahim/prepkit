import { z } from "zod";

import { locales } from "@/lib/seo/site";

import { interviewText } from "./interview";
import { AI_ROUND_DIMENSIONS } from "./rubric";

/**
 * AI-allowed round scenarios (prompt 67, Phase 5). A scenario is PrepKit-
 * written practice material: a task, code presented as assistant output and
 * an answer key of planted defects. Browser-safe; the answer key reaches the
 * browser only after the member's findings are stored.
 */

export const SCENARIO_MODES = ["review", "direct_verify"] as const;
export type ScenarioMode = (typeof SCENARIO_MODES)[number];
export const SCENARIO_LANGUAGES = [
  "typescript",
  "javascript",
  "python",
  "go",
  "java",
  "sql",
] as const;
export const SCENARIO_DIFFICULTIES = ["easy", "medium", "hard"] as const;
export const DEFECT_TYPES = [
  "wrong_logic",
  "edge_case",
  "concurrency",
  "security",
  "performance",
  "invented_api",
  "untestable_test",
  "dropped_requirement",
] as const;
export type DefectType = (typeof DEFECT_TYPES)[number];
export const DEFECT_SEVERITIES = ["low", "medium", "high"] as const;
export const SCENARIO_PHASES = ["fix", "extend", "optimize"] as const;
export const SCENARIO_LICENSE = "prepkit-original" as const;
export const SCENARIO_STATUSES = ["draft", "approved", "retired"] as const;

const text = (max: number) => z.string().trim().min(1).max(max);
const slug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(100);
const perLocale = <T extends z.ZodTypeAny>(schema: T) =>
  z
    .record(schema)
    .refine(
      (value) =>
        Object.keys(value).length === locales.length &&
        locales.every((locale) => value[locale] !== undefined),
      "Every scenario text exists in all eight locales",
    );
const lineRange = z
  .tuple([z.number().int().min(1), z.number().int().min(1)])
  .refine(([start, end]) => end >= start, "A range ends after it starts");

export const scenarioDefect = z
  .object({
    id: z.string().regex(/^d[0-9]{1,2}$/),
    lines: lineRange,
    type: z.enum(DEFECT_TYPES),
    severity: z.enum(DEFECT_SEVERITIES),
    /** Why it matters, per locale. */
    why: perLocale(text(500)),
    /** Accepted fixes, per locale; any one of them is enough. */
    fixes: perLocale(z.array(text(400)).min(1).max(3)),
  })
  .strict();
export type ScenarioDefect = z.infer<typeof scenarioDefect>;

/** One direct-and-verify phase: what the member asks for, and the flaws the simulated assistant plants. */
export const scenarioPhase = z
  .object({
    phase: z.enum(SCENARIO_PHASES),
    goal: perLocale(text(400)),
    /** Instructions to the simulated assistant (English, never shown). */
    flaws: z
      .array(
        z
          .object({
            type: z.enum(DEFECT_TYPES),
            instruction: text(400),
          })
          .strict(),
      )
      .min(1)
      .max(3),
  })
  .strict();

export const scenarioCopy = z
  .object({
    title: text(120),
    /** The task the code was meant to do, as a candidate would read it. */
    brief: text(1200),
  })
  .strict();

export const scenario = z
  .object({
    slug,
    mode: z.enum(SCENARIO_MODES),
    language: z.enum(SCENARIO_LANGUAGES),
    difficulty: z.enum(SCENARIO_DIFFICULTIES),
    starter: z.boolean(),
    copies: perLocale(scenarioCopy),
    /** Presented as assistant output: LTR, rendered as text, never run. */
    code: z.string().min(1).max(6000),
    defects: z.array(scenarioDefect).min(1).max(8),
    /** What a strong verification plan includes, per locale. */
    verificationPlan: perLocale(z.array(text(300)).min(2).max(6)),
    /** Direct-and-verify only: up to three phases. */
    script: z.array(scenarioPhase).max(3).optional(),
    license: z.literal(SCENARIO_LICENSE),
    status: z.enum(SCENARIO_STATUSES),
    reviewedAt: z.string().datetime(),
    /** "machine-verified" only when a Vitest defect proof ships with it. */
    verification: z.enum(["machine-verified", "not-machine-verified"]),
  })
  .strict()
  .superRefine((value, ctx) => {
    const lines = value.code.split("\n").length;
    for (const [index, defect] of value.defects.entries())
      if (defect.lines[1] > lines)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["defects", index, "lines"],
          message: `Line range beyond the ${lines} lines of code`,
        });
    const ids = value.defects.map((defect) => defect.id);
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Duplicate defect id",
      });
    if (value.mode === "direct_verify" && !value.script?.length)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["script"],
        message: "A direct-and-verify scenario needs its script",
      });
    if (value.mode === "review" && value.script)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["script"],
        message: "A review scenario has no script",
      });
    if (
      value.verification === "machine-verified" &&
      value.language !== "typescript"
    )
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["verification"],
        message: "Only TypeScript scenarios are machine-verified",
      });
  });
export type Scenario = z.infer<typeof scenario>;
export const scenarioFile = z
  .object({ version: z.literal(1), scenario })
  .strict();

// ── Review-mode findings and grading (R.6) ─────────────────────────────────

/**
 * Findings and plan together fit one accepted practice message (12,000
 * characters): 8 findings of three 400-character fields plus the plan.
 */
export const FINDINGS_MAX = 8;
const findingText = interviewText.pipe(z.string().max(400));
export const scenarioFinding = z
  .object({
    id: z.string().regex(/^f[0-9]{1,2}$/),
    lines: lineRange,
    what: findingText,
    why: findingText,
    fix: findingText,
  })
  .strict();
export type ScenarioFinding = z.infer<typeof scenarioFinding>;
export const scenarioFindings = z
  .object({
    findings: z.array(scenarioFinding).max(FINDINGS_MAX),
    /** A short verification plan, including one test that fails on the bug. */
    plan: interviewText.pipe(z.string().max(2000)),
  })
  .strict();
export type ScenarioFindings = z.infer<typeof scenarioFindings>;

/** Overlap of two inclusive line ranges, in lines. */
export function rangeOverlap(
  a: readonly [number, number],
  b: readonly [number, number],
) {
  return Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]) + 1);
}

/**
 * Pair findings with defects by line-range overlap, deterministically: the
 * pairs with the most overlap first (ties by defect then finding order),
 * each finding and each defect used once. Unpaired findings are false
 * alarms; unpaired defects are missed.
 */
export function pairFindings(
  findings: readonly Pick<ScenarioFinding, "id" | "lines">[],
  defects: readonly Pick<ScenarioDefect, "id" | "lines">[],
) {
  const candidates = defects.flatMap((defect, d) =>
    findings.flatMap((finding, f) => {
      const overlap = rangeOverlap(finding.lines, defect.lines);
      return overlap > 0
        ? [{ defect: defect.id, finding: finding.id, overlap, d, f }]
        : [];
    }),
  );
  candidates.sort((a, b) => b.overlap - a.overlap || a.d - b.d || a.f - b.f);
  const usedDefects = new Set<string>();
  const usedFindings = new Set<string>();
  const pairs: Array<{ defectId: string; findingId: string }> = [];
  for (const candidate of candidates) {
    if (
      usedDefects.has(candidate.defect) ||
      usedFindings.has(candidate.finding)
    )
      continue;
    usedDefects.add(candidate.defect);
    usedFindings.add(candidate.finding);
    pairs.push({ defectId: candidate.defect, findingId: candidate.finding });
  }
  return {
    pairs,
    missed: defects
      .filter((defect) => !usedDefects.has(defect.id))
      .map((d) => d.id),
    falseAlarms: findings
      .filter((finding) => !usedFindings.has(finding.id))
      .map((f) => f.id),
  };
}

/** The model's judgement of one paired explanation, and the round scores. */
const judgedPair = z
  .object({
    defectId: z.string(),
    findingId: z.string(),
    explanationCorrect: z.boolean(),
    fixAcceptable: z.boolean(),
  })
  .strict();
const roundCriterion = z.discriminatedUnion("status", [
  z
    .object({
      status: z.literal("assessed"),
      score: z.number().int().min(1).max(4),
      /** Quotes copied from the member's own findings, plan or messages. */
      evidence: z
        .array(interviewText.pipe(z.string().max(600)))
        .min(1)
        .max(3),
      tips: z
        .array(interviewText.pipe(z.string().max(300)))
        .min(1)
        .max(3),
    })
    .strict(),
  z
    .object({
      status: z.literal("not_assessed"),
      score: z.null(),
      evidence: z.tuple([]),
      tips: z.array(interviewText.pipe(z.string().max(300))).max(3),
    })
    .strict(),
]);
export type RoundCriterion = z.infer<typeof roundCriterion>;
export const roundDimensions = z
  .object(
    Object.fromEntries(
      AI_ROUND_DIMENSIONS.map((key) => [key, roundCriterion]),
    ) as {
      [K in (typeof AI_ROUND_DIMENSIONS)[number]]: typeof roundCriterion;
    },
  )
  .strict();
export const reviewGrade = z
  .object({
    pairs: z.array(judgedPair).max(FINDINGS_MAX),
    dimensions: roundDimensions,
  })
  .strict();
export type ReviewGrade = z.infer<typeof reviewGrade>;
export const directGrade = z.object({ dimensions: roundDimensions }).strict();
export type DirectGrade = z.infer<typeof directGrade>;

/**
 * Keep a round score only when every quote is an exact substring of the
 * member's own text; otherwise it becomes not assessed.
 */
export function verifiedRoundDimensions(
  dimensions: z.infer<typeof roundDimensions>,
  memberText: string,
): z.infer<typeof roundDimensions> {
  return Object.fromEntries(
    Object.entries(dimensions).map(([key, item]) => [
      key,
      item.status === "assessed" &&
      item.evidence.every((quote) => memberText.includes(quote))
        ? item
        : {
            status: "not_assessed",
            score: null,
            evidence: [],
            tips: item.tips,
          },
    ]),
  ) as z.infer<typeof roundDimensions>;
}

/** All text a member wrote in review mode, for quote checks. */
export function findingsText(value: ScenarioFindings): string {
  return [
    ...value.findings.flatMap((finding) => [
      finding.what,
      finding.why,
      finding.fix,
    ]),
    value.plan,
  ].join("\n");
}
