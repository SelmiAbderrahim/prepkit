import type { Locale } from "@/lib/i18n/config";
import { z } from "zod";
import {
  INTERVIEW_LANGUAGES,
  INTERVIEW_MODES,
  INTERVIEW_PERSONAS,
  type InterviewSettings,
  interviewModel,
  redactInterviewText,
} from "./interview";
import type { PracticeQuestion } from "./question-modes";

/**
 * Prompt 61 P2.2: the practice setup is four steps. Everything here is
 * non-secret setup state; a provider credential is never part of it (only
 * the credential leaf may keep one, and only when the member opts in).
 */
export const PRACTICE_SETUP_STEPS = [
  "question",
  "settings",
  "connect",
  "review",
] as const;
export type PracticeSetupStep = (typeof PRACTICE_SETUP_STEPS)[number];

/** Where the first question comes from. */
export type PracticeQuestionSource = "interviewer" | "catalog" | "landing";

export type PracticeSetup = {
  step: PracticeSetupStep;
  mode: InterviewSettings["mode"];
  source: PracticeQuestionSource;
  /** A catalog question; the server re-validates it when the session starts. */
  question: PracticeQuestion | null;
  /** The landing "try one question" prompt (`landing:<mode>`), if restored. */
  landing: { mode: InterviewSettings["mode"]; question: string } | null;
  persona: InterviewSettings["persona"];
  language: Locale;
  companyId: string;
  role: string;
  model: string;
};

export function defaultPracticeSetup(
  locale: Locale,
  mode: InterviewSettings["mode"] = "technical",
): PracticeSetup {
  return {
    step: "question",
    mode,
    source: "interviewer",
    question: null,
    landing: null,
    persona: "neutral",
    language: locale,
    companyId: "",
    role: "",
    model: "",
  };
}

const mode = z.enum(INTERVIEW_MODES);
const setupSchema = z
  .object({
    step: z.enum(PRACTICE_SETUP_STEPS),
    mode,
    source: z.enum(["interviewer", "catalog", "landing"]),
    question: z
      .object({
        id: z.string().uuid(),
        slug: z
          .string()
          .min(1)
          .max(200)
          .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
        title: z.string().min(1).max(300),
        mode,
      })
      .strict()
      .nullable(),
    landing: z
      .object({ mode, question: z.string().min(1).max(500) })
      .strict()
      .nullable(),
    persona: z.enum(INTERVIEW_PERSONAS),
    language: z.enum(INTERVIEW_LANGUAGES),
    companyId: z.string().max(80),
    role: z.string().max(120),
    model: z.union([z.literal(""), interviewModel]),
  })
  .strict();
const recordSchema = z
  .object({ v: z.literal(1), origin: z.string().max(1000), setup: setupSchema })
  .strict();

const MAX_RECORD = 8000;

/** Tab-scoped sibling of the `prepkit.practice.<owner>` work record. */
export function practiceSetupKey(owner: string): string {
  return `prepkit.practiceSetup.v1.${owner}`;
}

/**
 * The practice intent a page was opened with: the validated catalog
 * question, the `?mode=`, `?company=` and `?role=` values.
 */
export function practiceSetupOrigin(intent: {
  questionId: string | null;
  mode: string | null;
  company: string;
  role: string;
}): string {
  return JSON.stringify([
    intent.questionId,
    intent.mode,
    intent.company,
    intent.role,
  ]);
}

/** Opened without any intent: the plain Practice link or the nav. */
export const OPEN_PRACTICE_ORIGIN = practiceSetupOrigin({
  questionId: null,
  mode: null,
  company: "",
  role: "",
});

/**
 * Restore setup for the same practice intent (`origin`). A refresh or a
 * sign-in round trip keeps that URL; a new "Practice this" link does not,
 * so it starts fresh instead of reviving an older choice. Prompt 62 P1-7:
 * returning to the plain Practice page (no intent in the URL) resumes the
 * last setup of this tab, whatever intent started it.
 */
export function readPracticeSetup(
  owner: string,
  origin: string,
): PracticeSetup | null {
  try {
    const raw = sessionStorage.getItem(practiceSetupKey(owner));
    if (!raw || raw.length > MAX_RECORD || redactInterviewText(raw) !== raw)
      return null;
    const parsed = recordSchema.safeParse(JSON.parse(raw));
    if (
      !parsed.success ||
      (parsed.data.origin !== origin && origin !== OPEN_PRACTICE_ORIGIN)
    )
      return null;
    return parsed.data.setup as PracticeSetup;
  } catch {
    return null;
  }
}

export function savePracticeSetup(
  owner: string,
  origin: string,
  setup: PracticeSetup,
): boolean {
  try {
    const text = JSON.stringify({ v: 1, origin, setup });
    if (
      text.length > MAX_RECORD ||
      redactInterviewText(text) !== text ||
      !recordSchema.safeParse(JSON.parse(text)).success
    )
      return false;
    sessionStorage.setItem(practiceSetupKey(owner), text);
    return true;
  } catch {
    return false;
  }
}

/** Step 1 is done when the question source has what it needs for the mode. */
export function questionStepComplete(
  setup: Pick<PracticeSetup, "mode" | "source" | "question" | "landing">,
): boolean {
  if (setup.source === "catalog") return setup.question?.mode === setup.mode;
  if (setup.source === "landing") return setup.landing?.mode === setup.mode;
  return true;
}

/** A restored step never skips an incomplete earlier step. */
export function reachablePracticeStep(setup: PracticeSetup): PracticeSetupStep {
  if (!questionStepComplete(setup)) return "question";
  // A refresh clears an in-memory key; review reconnects first. A key kept
  // for this tab returns the page to review once it reconnects (practice.tsx).
  return setup.step === "review" ? "connect" : setup.step;
}

/**
 * P2.10: why a primary action is disabled. Each value maps to visible text
 * referenced by the control's `aria-describedby`. The first reason that
 * applies wins, so the member sees the most immediate thing to fix.
 */
export type PracticeBlock =
  | "busy"
  | "offline"
  | "question"
  | "catalogLoading"
  | "catalogError"
  | "model"
  | "key"
  | "keyFailed"
  | "answer"
  | "noTurns"
  | "unsaved";
export type PracticeCatalogStatus = "idle" | "loading" | "error" | "ready";

function first(checks: Array<[PracticeBlock, boolean]>): PracticeBlock | null {
  return checks.find(([, applies]) => applies)?.[0] ?? null;
}
function modelBlock(
  catalog: PracticeCatalogStatus,
  model: boolean,
): PracticeBlock | null {
  if (model) return null;
  if (catalog === "error") return "catalogError";
  return catalog === "ready" ? "model" : "catalogLoading";
}

export function questionBlock(input: {
  busy: boolean;
  complete: boolean;
}): PracticeBlock | null {
  return first([
    ["busy", input.busy],
    ["question", !input.complete],
  ]);
}

export function settingsBlock(input: {
  busy: boolean;
  catalog: PracticeCatalogStatus;
  model: boolean;
}): PracticeBlock | null {
  return input.busy ? "busy" : modelBlock(input.catalog, input.model);
}

export function startBlock(input: {
  busy: boolean;
  online: boolean;
  question: boolean;
  catalog: PracticeCatalogStatus;
  model: boolean;
  connected: boolean;
  keyFailed: boolean;
}): PracticeBlock | null {
  return (
    first([
      ["busy", input.busy],
      ["offline", !input.online],
      ["question", !input.question],
    ]) ??
    modelBlock(input.catalog, input.model) ??
    first([
      ["key", !input.connected],
      ["keyFailed", input.keyFailed],
    ])
  );
}

export function sendBlock(input: {
  busy: boolean;
  online: boolean;
  connected: boolean;
  answer: boolean;
}): PracticeBlock | null {
  return first([
    ["busy", input.busy],
    ["offline", !input.online],
    ["key", !input.connected],
    ["answer", !input.answer],
  ]);
}

export function finishBlock(input: {
  busy: boolean;
  online: boolean;
  connected: boolean;
  turns: number;
  unsaved: boolean;
}): PracticeBlock | null {
  return first([
    ["busy", input.busy],
    ["offline", !input.online],
    ["key", !input.connected],
    ["noTurns", input.turns === 0],
    ["unsaved", input.unsaved],
  ]);
}
