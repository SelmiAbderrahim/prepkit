import { z } from "zod";

import {
  INTERVIEW_LANGUAGES,
  INTERVIEW_MODES,
  redactInterviewText,
} from "./interview";
import { jobDimension } from "./rubric";

/**
 * Targeted prep for one job (prompt 67, Phase 1). Browser-safe contracts:
 * input limits, the model outputs (brief, question set, gap plan) and the
 * deterministic checks both sides run on them. A job post and a resume are
 * personal data: they are data inside every prompt, never instructions.
 */
export const JOB_POST_MIN = 80;
export const JOB_POST_MAX = 20000;
export const RESUME_MAX = 20000;
export const JOB_QUESTIONS = { min: 8, max: 12 } as const;
export const JOB_REQUIREMENTS_MAX = 15;
export const GAP_STEPS_MAX = 2;
/** The most bank questions the browser offers the question planner. */
export const JOB_CANDIDATE_QUESTIONS = 40;
/** Bump when the stored consent wording changes. */
export const JOB_CONSENT_VERSION = "2026-12-13";

export const JOB_ROUND_TYPES = [
  "recruiter_screen",
  "coding",
  "system_design",
  "behavioral",
  "ai_engineering",
  "ai_allowed",
  "take_home",
] as const;
export type JobRoundType = (typeof JOB_ROUND_TYPES)[number];

/** Text a member pasted: bounded, and never anything shaped like a secret. */
const pasted = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    // The whole text at once, so a secret split at any boundary is caught.
    .refine((value) => redactInterviewText(value) === value, {
      message: "interviewValidation",
    });
export const jobPostText = pasted(JOB_POST_MIN, JOB_POST_MAX);
export const resumeText = pasted(1, RESUME_MAX);

// Model output the server stores: never anything shaped like a secret, even
// when a request skips the browser's redaction.
const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => redactInterviewText(value) === value, {
      message: "interviewValidation",
    });
const quote = line(400);
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** How far ahead an interview date may be: about a year. */
export const INTERVIEW_DATE_MAX_DAYS = 366;
/**
 * An interview date a member sets: a real calendar day from yesterday (UTC)
 * to `INTERVIEW_DATE_MAX_DAYS` ahead. The bound keeps the dated plan small.
 */
export const interviewDay = isoDay.refine((value) => {
  const at = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== value)
    return false;
  const today = Date.parse(
    `${new Date().toISOString().slice(0, 10)}T00:00:00Z`,
  );
  return at >= today - DAY_MS && at <= today + INTERVIEW_DATE_MAX_DAYS * DAY_MS;
}, "jobValidation");

// ── Role brief (first model call) ──────────────────────────────────────────

export const briefRequirement = z
  .object({
    id: z.string().regex(/^r\d{1,2}$/),
    text: line(200),
    kind: z.enum(["skill", "experience", "responsibility"]),
    importance: z.enum(["must", "nice"]),
    /** Exact text from the job post. */
    quote,
    /** Exact text from the resume, or null: no evidence in the resume. */
    resumeQuote: quote.nullable(),
    /**
     * Whether the resume matched this requirement. Set by `verifyBrief`, and
     * kept when the quoted line itself is not stored, so the gap plan still
     * knows a resume was given. A yes or no only, never resume text.
     */
    resumeEvidence: z.boolean().optional(),
  })
  .strict();
export const roleBrief = z
  .object({
    postKind: z.enum(["job_post", "not_a_job_post"]),
    technical: z.boolean(),
    title: line(160),
    company: line(160).nullable(),
    seniority: z
      .object({
        level: z.enum(["junior", "mid", "senior", "staff", "unclear"]),
        quote: quote.nullable(),
      })
      .strict(),
    rounds: z
      .array(
        z
          .object({ type: z.enum(JOB_ROUND_TYPES), quote: quote.nullable() })
          .strict(),
      )
      .max(6),
    requirements: z.array(briefRequirement).max(JOB_REQUIREMENTS_MAX),
  })
  .strict()
  .superRefine((brief, ctx) => {
    if (
      new Set(brief.requirements.map((item) => item.id)).size !==
      brief.requirements.length
    )
      ctx.addIssue({
        code: "custom",
        message: "requirement ids must be unique",
      });
  });
export type RoleBrief = z.infer<typeof roleBrief>;
export type BriefRequirement = z.infer<typeof briefRequirement>;

/**
 * Keep only what the source supports: a requirement whose job-post quote is
 * not an exact substring is dropped; a resume quote that is not found
 * becomes "no evidence in resume". Without a resume, every resume quote is
 * null. The browser runs it on the model's reply; the server runs the
 * job-post half again before it stores anything.
 */
export function verifyBrief(
  brief: RoleBrief,
  post: string,
  resume: string | null,
): RoleBrief {
  const inPost = (value: string | null) =>
    value !== null && post.includes(value);
  return {
    ...brief,
    seniority: {
      ...brief.seniority,
      quote: inPost(brief.seniority.quote) ? brief.seniority.quote : null,
    },
    rounds: brief.rounds.map((round) => ({
      ...round,
      quote: inPost(round.quote) ? round.quote : null,
    })),
    requirements: brief.requirements
      .filter((item) => post.includes(item.quote))
      .map((item) => {
        const resumeQuote =
          resume && item.resumeQuote && resume.includes(item.resumeQuote)
            ? item.resumeQuote
            : null;
        return { ...item, resumeQuote, resumeEvidence: resumeQuote !== null };
      }),
  };
}

/** Why a model reply needs another try, for the structured helper. */
export function briefProblem(brief: RoleBrief, post: string): string | null {
  if (brief.postKind === "not_a_job_post") return null;
  const missing = brief.requirements.filter(
    (item) => !post.includes(item.quote),
  );
  if (missing.length > brief.requirements.length / 2)
    return "Most requirement quotes are not exact text from the job post. Copy each quote character for character.";
  return brief.requirements.length ? null : "No requirement was listed.";
}

/** What the member can change before saving. Quotes cannot be edited. */
export const briefEdit = z
  .object({
    title: line(160),
    company: line(160).nullable(),
    requirements: z
      .array(
        z
          .object({
            id: z.string().regex(/^r\d{1,2}$/),
            text: line(200),
            importance: z.enum(["must", "nice"]),
          })
          .strict(),
      )
      .min(1)
      .max(JOB_REQUIREMENTS_MAX),
  })
  .strict();
export type BriefEdit = z.infer<typeof briefEdit>;

/** Apply an edit: rename, reweigh or remove requirements; never add quotes. */
export function applyBriefEdit(brief: RoleBrief, edit: BriefEdit): RoleBrief {
  const kept = new Map(edit.requirements.map((item) => [item.id, item]));
  return {
    ...brief,
    title: edit.title,
    company: edit.company,
    requirements: brief.requirements.flatMap((item) => {
      const change = kept.get(item.id);
      return change
        ? [{ ...item, text: change.text, importance: change.importance }]
        : [];
    }),
  };
}

// ── Question set (second model call) ───────────────────────────────────────

export const jobQuestion = z
  .object({
    id: z.string().regex(/^q\d{1,2}$/),
    mode: z.enum(INTERVIEW_MODES),
    text: line(2000),
    followUps: z.array(line(400)).max(3),
    requirementId: z.string().regex(/^r\d{1,2}$/),
    reason: line(240),
    /** An approved bank question the server offered, or null: generated. */
    bankId: z.string().uuid().nullable(),
    /** A job dimension this question probes, if any. */
    dimension: z.enum(["job_1", "job_2", "job_3"]).nullable(),
  })
  .strict();
export const jobQuestionSet = z
  .object({
    questions: z
      .array(jobQuestion)
      .min(JOB_QUESTIONS.min)
      .max(JOB_QUESTIONS.max),
    dimensions: z.array(jobDimension).max(3),
  })
  .strict()
  .superRefine((set, ctx) => {
    if (
      new Set(set.questions.map((item) => item.id)).size !==
      set.questions.length
    )
      ctx.addIssue({ code: "custom", message: "question ids must be unique" });
    const keys = new Set(set.dimensions.map((item) => item.key));
    if (keys.size !== set.dimensions.length)
      ctx.addIssue({
        code: "custom",
        message: "dimension keys must be unique",
      });
    for (const item of set.questions)
      if (item.dimension && !keys.has(item.dimension))
        ctx.addIssue({
          code: "custom",
          message: `${item.id}: unknown dimension`,
        });
  });
export type JobQuestionSet = z.infer<typeof jobQuestionSet>;

export function questionSetProblem(
  set: JobQuestionSet,
  brief: RoleBrief,
  bankIds: ReadonlySet<string>,
): string | null {
  const requirements = new Set(brief.requirements.map((item) => item.id));
  const bad = set.questions.filter(
    (item) =>
      !requirements.has(item.requirementId) ||
      (item.bankId !== null && !bankIds.has(item.bankId)),
  );
  return bad.length
    ? `Questions ${bad.map((item) => item.id).join(", ")} name a requirement or bank id that was not supplied.`
    : null;
}

/** Modes in the set, in the fixed mode order; each mode is one round. */
export function roundModes(set: JobQuestionSet) {
  return INTERVIEW_MODES.filter((mode) =>
    set.questions.some((item) => item.mode === mode),
  );
}

// ── Gap plan (third model call) ────────────────────────────────────────────

export const GAP_SEVERITIES = ["high", "medium", "low"] as const;
const candidateId = z
  .string()
  .regex(
    /^(listing|step|question):[0-9a-f-]{36}$|^drill:[a-z][a-z0-9_]{0,39}$/,
  );
export const gapEvidence = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("answer"),
      turnId: z.string().uuid(),
      excerpt: quote,
    })
    .strict(),
  z.object({ kind: z.literal("missing_resume") }).strict(),
  z.object({ kind: z.literal("no_resume") }).strict(),
  /** The resume covers it, but no practice answer showed it yet. */
  z
    .object({ kind: z.literal("not_shown") })
    .strict(),
]);
export const fullGap = z
  .object({
    id: z.string().regex(/^g\d{1,2}$/),
    title: line(120),
    severity: z.enum(GAP_SEVERITIES),
    requirementId: z.string().regex(/^r\d{1,2}$/),
    evidence: gapEvidence,
    explanation: line(600),
    nextSteps: z
      .array(z.object({ candidateId, why: line(200) }).strict())
      .min(1)
      .max(GAP_STEPS_MAX),
  })
  .strict();
export const gapTitle = z
  .object({
    title: line(120),
    severity: z.enum(GAP_SEVERITIES),
    requirementId: z.string().regex(/^r\d{1,2}$/),
  })
  .strict();
export const gapPlan = z
  .object({
    gaps: z.array(fullGap).max(JOB_REQUIREMENTS_MAX),
    /** Gaps listed by title and severity only. */
    more: z.array(gapTitle).max(JOB_REQUIREMENTS_MAX),
  })
  .strict();
export type GapPlan = z.infer<typeof gapPlan>;
export type FullGap = z.infer<typeof fullGap>;

const SEVERITY_RANK = { high: 0, medium: 1, low: 2 } as const;

/**
 * Make a plan safe to store: known requirements only, one gap per
 * requirement, ranked by severity, answer quotes checked against the member's own turns, and
 * next steps limited to the candidates the server supplied. A quote that is
 * not found becomes the resume or no-resume evidence of that requirement.
 */
export function normalizeGapPlan(
  plan: GapPlan,
  input: {
    brief: RoleBrief;
    hasResume: boolean;
    turns: ReadonlyArray<{ id: string; role: string; content: string }>;
    candidates: ReadonlySet<string>;
  },
): GapPlan {
  const requirements = new Map(
    input.brief.requirements.map((item) => [item.id, item]),
  );
  const seen = new Set<string>();
  const missing = (requirementId: string) =>
    !input.hasResume
      ? ({ kind: "no_resume" } as const)
      : hasResumeEvidence(requirements.get(requirementId))
        ? ({ kind: "not_shown" } as const)
        : ({ kind: "missing_resume" } as const);
  const full = plan.gaps
    .filter(
      (gap) =>
        requirements.has(gap.requirementId) &&
        !seen.has(gap.requirementId) &&
        seen.add(gap.requirementId),
    )
    .map((gap) => {
      const given = gap.evidence;
      const found =
        given.kind === "answer" &&
        input.turns.some(
          (turn) =>
            turn.role === "user" &&
            turn.id === given.turnId &&
            turn.content.includes(given.excerpt),
        );
      const evidence = found ? given : missing(gap.requirementId);
      return {
        ...gap,
        evidence,
        nextSteps: gap.nextSteps.filter((step) =>
          input.candidates.has(step.candidateId),
        ),
      };
    })
    .filter((gap) => gap.nextSteps.length > 0)
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
  const titles = plan.more.filter(
    (gap) =>
      requirements.has(gap.requirementId) &&
      !seen.has(gap.requirementId) &&
      seen.add(gap.requirementId),
  );
  return {
    gaps: full.map((gap, index) => ({ ...gap, id: `g${index + 1}` })),
    more: titles.sort(
      (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity],
    ),
  };
}

/** The resume matched a requirement, whether or not its line is stored. */
export function hasResumeEvidence(item: BriefRequirement | undefined): boolean {
  return Boolean(item?.resumeQuote || item?.resumeEvidence);
}

/**
 * What the browser sends at consent: quoted resume lines only when the
 * member chose to store them. The yes or no per requirement stays.
 */
export function briefForStorage(
  brief: RoleBrief,
  includeResumeLines: boolean,
): RoleBrief {
  return includeResumeLines
    ? brief
    : {
        ...brief,
        requirements: brief.requirements.map((item) => ({
          ...item,
          resumeEvidence: hasResumeEvidence(item),
          resumeQuote: null,
        })),
      };
}

// ── Dated plan (no model) ──────────────────────────────────────────────────

export type DatedPlanItem =
  | {
      kind: "step";
      gapId: string;
      title: string;
      severity: FullGap["severity"];
      candidateId: string;
    }
  | { kind: "round" }
  | { kind: "review" };
export type DatedPlanDay = { date: string; items: DatedPlanItem[] };

const DAY_MS = 86_400_000;
function utcDay(value: string): number {
  return Date.UTC(
    +value.slice(0, 4),
    +value.slice(5, 7) - 1,
    +value.slice(8, 10),
  );
}
const isoOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * Lay the gap plan's next steps out day by day, from `today` to the day
 * before the interview (UTC calendar days). Steps keep their severity order
 * and are spread evenly; with three or more days, a full practice round
 * comes two days before; the last day is review only. An interview today or
 * in the past returns one day that holds everything.
 */
export function datedPlan(input: {
  today: string;
  interviewDate: string;
  gaps: ReadonlyArray<Pick<FullGap, "id" | "title" | "severity" | "nextSteps">>;
}): DatedPlanDay[] {
  const steps: DatedPlanItem[] = input.gaps.flatMap((gap) =>
    gap.nextSteps.map((step) => ({
      kind: "step" as const,
      gapId: gap.id,
      title: gap.title,
      severity: gap.severity,
      candidateId: step.candidateId,
    })),
  );
  const start = utcDay(input.today);
  // Bounded even for a stored date from before the input limit existed.
  const days = Math.min(
    Math.round((utcDay(input.interviewDate) - start) / DAY_MS),
    INTERVIEW_DATE_MAX_DAYS,
  );
  if (days <= 1)
    return [{ date: input.today, items: [...steps, { kind: "review" }] }];
  const out: DatedPlanDay[] = Array.from({ length: days }, (_, index) => ({
    date: isoOf(start + index * DAY_MS),
    items: [],
  }));
  const last = out.length - 1;
  const round = days >= 3 ? last - 1 : -1;
  const open = out
    .map((_, index) => index)
    .filter((index) => index !== last && index !== round);
  steps.forEach((step, index) => {
    const slot =
      open[Math.floor((index * open.length) / Math.max(steps.length, 1))] ??
      open[0] ??
      0;
    out[slot]?.items.push(step);
  });
  if (round >= 0) out[round]?.items.push({ kind: "round" });
  out[last]?.items.push({ kind: "review" });
  return out;
}

// ── Resume handling (browser) ──────────────────────────────────────────────

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// International (+ prefix), North American and trunk-prefixed numbers.
// Year ranges such as 2019-2024 are not phone numbers.
const PHONE =
  /\+\d[\d ().-]{7,}\d\b|\(?\b\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b|\b0\d{2,4}[ .-]\d{3,4}[ .-]\d{3,4}\b/g;
// A number after a phone label in any of the eight languages, and the
// French 0X XX XX XX XX form. Unlabelled local numbers in other formats can
// remain: digit groups alone also match dates such as 12.03.2024, so the
// member checks the preview before anything is sent.
const LABELLED_PHONE =
  /(?<!\p{L})(?:phone|tel|mobile|cell|teléfono|telefono|móvil|movil|téléphone|telephone|portable|telefon|handy|mobil|телефон|тел|моб|电话|手机|電話|携帯|هاتف|جوال)\.?\s*[:：]?\s*\+?\d[\d ().-]{5,}\d/giu;
const FRENCH_PHONE = /\b0\d(?:[ .]\d{2}){4}\b/g;
const PROFILE =
  /\b(?:https?:\/\/)?(?:www\.)?(?:linkedin\.com|github\.com|gitlab\.com|twitter\.com|x\.com|t\.me|instagram\.com|facebook\.com|[a-z0-9-]+\.(?:me|dev|io|page|site))\/?\S*/gi;
const STREET =
  /\b\d{1,5}\s+(?:[A-Za-zÀ-ɏ'.-]+\s){0,4}(?:street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|way|court|ct|place|pl|straße|strasse|rue|calle|via)\b\.?/gi;

/**
 * Remove obvious contact details from a resume before it goes anywhere:
 * email addresses, phone numbers, street addresses and profile URLs. A line
 * that held only contact details disappears; other lines lose just the
 * detail. This is a best-effort filter, which is why the member sees the
 * exact text that will be sent.
 */
export function stripContactLines(text: string): {
  text: string;
  removed: number;
} {
  let removed = 0;
  const lines = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .flatMap((line) => {
      let next = line;
      let street = false;
      for (const pattern of [
        EMAIL,
        PROFILE,
        STREET,
        LABELLED_PHONE,
        FRENCH_PHONE,
        PHONE,
      ])
        next = next.replace(pattern, () => {
          removed++;
          street ||= pattern === STREET;
          return "";
        });
      if (next === line) return [line];
      const rest = next.replace(/[\s|,;:•·/()–—-]+/g, "");
      // What is left of an address line is its town or postcode, and a
      // short label ("Phone:", "Email") is left of any other contact line.
      const label = /^[\p{L} ]{1,20}:?$/u.test(next.trim());
      return rest.length < 3 || label || (street && rest.length < 40)
        ? []
        : [next.replace(/\s{2,}/g, " ").trim()];
    });
  return {
    text: lines
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
    removed,
  };
}

// ── Bank candidates (browser) ──────────────────────────────────────────────

export type BankQuestion = {
  id: string;
  title: string;
  topicId: string;
  mode: (typeof INTERVIEW_MODES)[number];
};
const tokens = (text: string) =>
  new Set(
    text
      .toLowerCase()
      .normalize("NFKC")
      .split(/[^\p{L}\p{N}+#]+/u)
      .filter((word) => word.length > 2),
  );

/**
 * Choose the bank questions most related to a job post, in the browser, so
 * the post itself never has to reach PrepKit to pick them.
 */
export function rankBankQuestions(
  post: string,
  bank: readonly BankQuestion[],
  limit = JOB_CANDIDATE_QUESTIONS,
): BankQuestion[] {
  const words = tokens(post);
  return bank
    .map((item, index) => {
      let score = 0;
      for (const word of tokens(
        `${item.title} ${item.topicId.replace(/-/g, " ")}`,
      ))
        if (words.has(word)) score++;
      return { item, score, index };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.item);
}

// ── Procedure inputs ────────────────────────────────────────────────────────

export const jobCreate = z
  .object({
    requestId: z.string().uuid(),
    language: z.enum(INTERVIEW_LANGUAGES),
    jobPost: jobPostText,
    companyId: z.string().uuid().nullable(),
    interviewDate: interviewDay.nullable(),
    roundType: z.enum(JOB_ROUND_TYPES).nullable(),
    brief: roleBrief,
    /** Whether the brief's resume quotes are stored with it. */
    includeResumeLines: z.boolean(),
    /** Whether a resume was added at all; never its text. */
    resumeProvided: z.boolean(),
    consent: z.literal(JOB_CONSENT_VERSION),
    promptVersion: z.string().max(40),
  })
  .strict();
export type JobCreate = z.infer<typeof jobCreate>;
