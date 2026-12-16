import { z } from "zod";

import {
  CORE_DIMENSIONS,
  CORE_RUBRIC,
  type RubricRef,
  extraDimensionKeys,
} from "./rubric";

// T1/T3: bounded, strict, key-free data shared by the browser and server.
export const INTERVIEW_MODES = [
  "technical",
  "behavioral",
  "system_design",
  "genai",
] as const;
/** See `kind` on `prepkit_interview_sessions`. */
export const INTERVIEW_SESSION_KINDS = [
  "mock",
  "job",
  "drill",
  "ai_round",
] as const;
export type InterviewSessionKind = (typeof INTERVIEW_SESSION_KINDS)[number];
export const INTERVIEW_PERSONAS = [
  "supportive",
  "neutral",
  "challenging",
] as const;
export const INTERVIEW_LANGUAGES = [
  "en",
  "es",
  "fr",
  "de",
  "ar",
  "ru",
  "zh",
  "ja",
] as const;
export const RUBRIC_CRITERIA = CORE_DIMENSIONS;
export const ANTI_REPEAT_WINDOW = 40;
export const MAX_INTERVIEW_TURNS = 100;
export const OPENROUTER_ORIGIN = "https://openrouter.ai";
export const INTERVIEW_PROVIDER_REGISTRY = {
  openrouter: { available: true, origin: OPENROUTER_ORIGIN },
  openai: { available: false },
  anthropic: { available: false },
  google: { available: false },
  ollama: { available: false },
} as const;

/** Official page where a member creates an OpenRouter key (docs, 2026-10-03). */
export const OPENROUTER_KEYS_URL = "https://openrouter.ai/keys";
/** OpenRouter's data collection and retention documentation. */
export const OPENROUTER_PRIVACY_URL =
  "https://openrouter.ai/docs/guides/privacy/data-collection";
/** Shape hint only: OpenRouter keys start with this prefix. */
export const OPENROUTER_KEY_PREFIX = "sk-or-";

/** The request parameter that caps output tokens, as listed by the catalog. */
export type InterviewModelOutputLimit = "max_tokens" | "max_completion_tokens";
/** One eligible chat model. Prices are exact USD decimal strings or null. */
export type InterviewModelOption = {
  id: string;
  label: string;
  inputPricePer1k: string | null;
  outputPricePer1k: string | null;
  contextLength: number | null;
  /** null when the catalog does not report supported parameters. */
  outputLimit: InterviewModelOutputLimit | null;
  recommended: boolean;
  rank?: number;
};
export type InterviewModelCatalog = {
  models: InterviewModelOption[];
  /** true when the last refresh failed and an older catalog is served. */
  stale: boolean;
  fetchedAt: string;
};

/**
 * P2.5: curated recommendations, verified against the public OpenRouter
 * catalog (`GET /api/v1/models`) and its documentation on `verifiedOn`.
 * Each id was the target of OpenRouter's own `~vendor/...-latest` alias, text
 * output only, listed `max_tokens`, had no expiration date and a published
 * price. Order is the default rank: listed price, cheapest first. This is not
 * a claim about interview or assessment quality. At runtime a recommendation
 * is shown only while the same id is in the eligible catalog.
 */
export const RECOMMENDED_INTERVIEW_MODELS = [
  {
    id: "openai/gpt-6-luna",
    rationale:
      "Target of ~openai/gpt-luna-latest; lowest listed price of the set (USD 0.0001 in / 0.0005 out per 1K tokens); 1.05M context.",
    verifiedOn: "2026-10-06",
  },
  {
    id: "deepseek/deepseek-v4.1-flash",
    rationale:
      "Target of ~deepseek/deepseek-flash-latest; low listed price (USD 0.0003 in / 0.0012 out per 1K tokens); second vendor family.",
    verifiedOn: "2026-10-06",
  },
  {
    id: "google/gemini-3.8-flash",
    rationale:
      "Target of ~google/gemini-flash-latest; mid listed price (USD 0.00075 in / 0.00375 out per 1K tokens); third vendor family.",
    verifiedOn: "2026-10-06",
  },
  {
    id: "z-ai/glm-5.3",
    rationale:
      "Target of ~z-ai/glm-latest; text-only input and output (USD 0.00007 in / 0.007 out per 1K tokens, rechecked 2026-10-06).",
    verifiedOn: "2026-10-06",
  },
  {
    id: "anthropic/claude-sonnet-5.5",
    rationale:
      "Target of ~anthropic/claude-sonnet-latest; higher listed price (USD 0.002 in / 0.01 out per 1K tokens); mandatory reasoning bills extra output tokens.",
    verifiedOn: "2026-10-06",
  },
  {
    id: "openai/gpt-6.1-sol",
    rationale:
      "Target of ~openai/gpt-sol-latest; higher listed price (USD 0.002 in / 0.01 out per 1K tokens); mandatory reasoning bills extra output tokens.",
    verifiedOn: "2026-10-06",
  },
] as const satisfies ReadonlyArray<{
  id: string;
  rationale: string;
  verifiedOn: string;
}>;

/**
 * Visible assumptions for the session cost estimate. A member answer re-sends
 * the system prompt and the growing transcript, so input dominates.
 */
export const INTERVIEW_COST_ASSUMPTIONS = {
  answers: 12,
  inputTokensPerAnswer: 3000,
  outputTokensPerAnswer: 500,
  reportInputTokens: 10000,
  reportOutputTokens: 2000,
} as const;

// Exact decimal arithmetic for prices: a value is an integer of units scaled
// by 10^-scale. No floating point is used for money.
type ScaledDecimal = { units: bigint; scale: number };
const plainDecimal = /^(\d{1,12})(?:\.(\d{1,30}))?$/;
function parseDecimal(value: unknown): ScaledDecimal | null {
  if (typeof value !== "string") return null;
  const match = plainDecimal.exec(value.trim());
  if (!match) return null;
  const fraction = match[2] ?? "";
  return {
    units: BigInt(`${match[1]}${fraction}`),
    scale: fraction.length,
  };
}
function formatDecimal({ units, scale }: ScaledDecimal): string {
  const digits = units.toString().padStart(scale + 1, "0");
  const whole = digits.slice(0, digits.length - scale);
  const fraction = digits.slice(digits.length - scale).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}
function times(value: ScaledDecimal, factor: number): ScaledDecimal {
  return { units: value.units * BigInt(factor), scale: value.scale };
}
function plus(left: ScaledDecimal, right: ScaledDecimal): ScaledDecimal {
  const scale = Math.max(left.scale, right.scale);
  return {
    units:
      left.units * 10n ** BigInt(scale - left.scale) +
      right.units * 10n ** BigInt(scale - right.scale),
    scale,
  };
}

/** USD per token (catalog unit) to USD per 1,000 tokens, exactly. */
export function usdPerTokenToPer1k(value: unknown): string | null {
  const parsed = parseDecimal(value);
  return parsed ? formatDecimal(times(parsed, 1000)) : null;
}

export type InterviewCostEstimate = {
  inputTokens: number;
  outputTokens: number;
  inputUsd: string;
  outputUsd: string;
  totalUsd: string;
};
/** An estimate from the visible assumptions; null when a price is unknown. */
export function estimateInterviewCost(
  option: Pick<InterviewModelOption, "inputPricePer1k" | "outputPricePer1k">,
): InterviewCostEstimate | null {
  const input = parseDecimal(option.inputPricePer1k);
  const output = parseDecimal(option.outputPricePer1k);
  if (!input || !output) return null;
  const a = INTERVIEW_COST_ASSUMPTIONS;
  const inputTokens = a.answers * a.inputTokensPerAnswer + a.reportInputTokens;
  const outputTokens =
    a.answers * a.outputTokensPerAnswer + a.reportOutputTokens;
  // Prices are per 1,000 tokens; token counts here are multiples of 1,000.
  const inputCost = times(input, inputTokens / 1000);
  const outputCost = times(output, outputTokens / 1000);
  return {
    inputTokens,
    outputTokens,
    inputUsd: formatDecimal(inputCost),
    outputUsd: formatDecimal(outputCost),
    totalUsd: formatDecimal(plus(inputCost, outputCost)),
  };
}

/**
 * Prompt 67: what one more feedback request would add. PrepKit asks again
 * once when a structured reply is not valid, so the estimate says so.
 */
export function estimateReportRetry(
  option: Pick<InterviewModelOption, "inputPricePer1k" | "outputPricePer1k">,
): string | null {
  const input = parseDecimal(option.inputPricePer1k);
  const output = parseDecimal(option.outputPricePer1k);
  if (!input || !output) return null;
  const a = INTERVIEW_COST_ASSUMPTIONS;
  return formatDecimal(
    plus(
      times(input, a.reportInputTokens / 1000),
      times(output, a.reportOutputTokens / 1000),
    ),
  );
}

/** Defense in depth; errors themselves are never serialized or logged. */
export function redactInterviewText(value: string, secret?: string): string {
  const withoutSecret = secret ? value.split(secret).join("[REDACTED]") : value;
  return withoutSecret
    .replace(
      /\bsk-(?:or-v1-|ant-api\d+-|proj-)?[A-Za-z0-9_-]{12,}\b/g,
      "[REDACTED]",
    )
    .replace(/\bAIza[A-Za-z0-9_-]{20,}\b/g, "[REDACTED]")
    .replace(/\bBearer\s+[^\s"'<>]+/gi, "Bearer [REDACTED]");
}

export const interviewText = z
  .string()
  .trim()
  .min(1)
  .max(12000)
  .refine(
    (value) => redactInterviewText(value) === value,
    "interviewValidation",
  );
export const interviewModel = z
  .string()
  .min(3)
  .max(160)
  .regex(/^[a-z0-9][a-z0-9._-]*\/[a-zA-Z0-9][a-zA-Z0-9._:\/-]*$/);
export const interviewCreate = z
  .object({
    requestId: z.string().uuid(),
    mode: z.enum(INTERVIEW_MODES),
    persona: z.enum(INTERVIEW_PERSONAS),
    language: z.enum(INTERVIEW_LANGUAGES),
    companyId: z.string().uuid().nullable(),
    /** Prompt 61 P2.3: approved catalog question, re-validated on create. */
    questionId: z.string().uuid().nullable().optional(),
    /** Prompt 67: an approved PrepKit original question, also re-validated. */
    originalQuestionId: z.string().uuid().nullable().optional(),
    provider: z.literal("openrouter"),
    model: interviewModel,
  })
  .strict();
export const interviewReference = z
  .object({ sessionId: z.string().uuid() })
  .strict();
export const interviewPrepare = interviewReference
  .extend({ requestId: z.string().uuid(), content: interviewText })
  .strict();
export const interviewComplete = interviewReference
  .extend({ requestId: z.string().uuid(), content: interviewText })
  .strict();
export const interviewRelease = interviewReference
  .extend({ requestId: z.string().uuid() })
  .strict();

const evidence = z
  .object({ turnId: z.string().uuid(), excerpt: interviewText })
  .strict();
export const rubricCriterion = z.discriminatedUnion("status", [
  z
    .object({
      status: z.literal("assessed"),
      score: z.number().int().min(1).max(4),
      evidence: z.array(evidence).min(1).max(5),
      tips: z.array(interviewText).min(1).max(3),
    })
    .strict(),
  z
    .object({
      status: z.literal("not_assessed"),
      score: z.null(),
      evidence: z.tuple([]),
      tips: z.array(interviewText).max(3),
    })
    .strict(),
]);
export const interviewReport = z
  .object({
    correctness: rubricCriterion,
    communication: rubricCriterion,
    tradeoffs: rubricCriterion,
    ai_fluency: rubricCriterion,
    notAssessed: z.array(z.enum(RUBRIC_CRITERIA)).max(4),
    /**
     * Prompt 67: extension and job-scoped dimensions, present only when the
     * session's rubric has them. Their own status says what was assessed.
     */
    extensions: z.record(rubricCriterion).optional(),
  })
  .strict()
  .superRefine((report, ctx) => {
    const expected = RUBRIC_CRITERIA.filter(
      (key) => report[key].status === "not_assessed",
    );
    if (
      new Set(report.notAssessed).size !== report.notAssessed.length ||
      expected.some((key) => !report.notAssessed.includes(key)) ||
      expected.length !== report.notAssessed.length
    ) {
      ctx.addIssue({ code: "custom", message: "interviewValidation" });
    }
  });
export type InterviewReport = z.infer<typeof interviewReport>;
export type RubricCriterionResult = z.infer<typeof rubricCriterion>;
export type InterviewSettings = Omit<
  z.infer<typeof interviewCreate>,
  "requestId"
>;
export type InterviewTranscriptTurn = {
  id: string;
  role: "user" | "assistant";
  content: string;
};

export const NOT_ASSESSED: RubricCriterionResult = {
  status: "not_assessed",
  score: null,
  evidence: [],
  tips: [],
};

/**
 * T3: absence of matching member evidence becomes not assessed, never zero.
 * The one evidence rule for every graded dimension: each excerpt must be an
 * exact substring of the member turn it names.
 */
export function verifiedCriterion(
  item: RubricCriterionResult,
  turns: InterviewTranscriptTurn[],
): RubricCriterionResult {
  if (item.status !== "assessed") return item;
  return item.evidence.every((entry) =>
    turns.some(
      (turn) =>
        turn.id === entry.turnId &&
        turn.role === "user" &&
        turn.content.includes(entry.excerpt),
    ),
  )
    ? item
    : { ...NOT_ASSESSED, evidence: [], tips: [] };
}

/**
 * Validate a set of named dimensions (prompt 67): a drill grades one, an
 * AI-allowed round grades five. A missing dimension is not assessed; an
 * unknown one is an error.
 */
export function validateDimensionEvidence(
  value: unknown,
  turns: InterviewTranscriptTurn[],
  keys: readonly string[],
): Record<string, RubricCriterionResult> {
  const parsed = z.record(rubricCriterion).parse(value);
  if (Object.keys(parsed).some((key) => !keys.includes(key)))
    throw new Error("interviewValidation");
  return Object.fromEntries(
    keys.map((key) => [
      key,
      verifiedCriterion(
        parsed[key] ?? { ...NOT_ASSESSED, evidence: [], tips: [] },
        turns,
      ),
    ]),
  );
}

export function validateInterviewEvidence(
  value: unknown,
  turns: InterviewTranscriptTurn[],
  rubric: RubricRef = CORE_RUBRIC,
): InterviewReport {
  const report = interviewReport.parse(value);
  for (const key of RUBRIC_CRITERIA)
    report[key] = verifiedCriterion(report[key], turns);
  report.notAssessed = RUBRIC_CRITERIA.filter(
    (key) => report[key].status === "not_assessed",
  );
  const extra = extraDimensionKeys(rubric);
  if (extra.length)
    report.extensions = validateDimensionEvidence(
      report.extensions ?? {},
      turns,
      extra,
    );
  else if (report.extensions) throw new Error("interviewValidation");
  return report;
}

export function questionFingerprintText(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
