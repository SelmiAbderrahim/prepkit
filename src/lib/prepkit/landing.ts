import { type Locale, prefixLocale } from "@/lib/i18n/config";

import type { ALLOWS_AI_VALUES, VERIFICATION_STATUSES } from "./companies";
import { INTERVIEW_MODES, type RUBRIC_CRITERIA } from "./interview";
import {
  PREPKIT_PATHS,
  type SearchFilterKey,
  type SearchParamsInput,
  authFlowHref,
  searchHref,
} from "./shell";
import { type InterviewMode, practiceIntentPath } from "./sign-in-intent";

/**
 * Pure helpers for the localized home route (prompt 46). Everything a
 * section shows that is not read from the database comes from here, so a
 * value can only exist once: taxonomy from the registries.
 */

// ── Hero ────────────────────────────────────────────────────────────────────

/**
 * Example queries under the search box. Each is a real result page built
 * from a registry filter, so the link stays valid in every locale, or a
 * query that the placeholder already names and that has a strong first
 * result (prompt 62 P1-25: "dynamic programming" opens on the dynamic
 * programming cheatsheet; the curated synonyms cover its translations).
 */
export const LANDING_EXAMPLE_QUERIES = [
  { id: "systemDesign", params: { topic: "system-design" } },
  { id: "behavioral", params: { topic: "behavioral" } },
  { id: "frontend", params: { role: "frontend-engineer" } },
  { id: "dynamicProgramming", params: { q: "dynamic programming" } },
] as const satisfies readonly { id: string; params: SearchParamsInput }[];

/** Popular searches for the search page's empty state, in display order.
 * The chip label for `dynamicProgramming` is the registry topic label
 * `prepkit.registries.topics.dynamic-programming`. */
export const SEARCH_POPULAR_QUERY_IDS = [
  "systemDesign",
  "behavioral",
  "dynamicProgramming",
] as const satisfies readonly LandingExampleQueryId[];

export type LandingExampleQueryId =
  (typeof LANDING_EXAMPLE_QUERIES)[number]["id"];

export function exampleQueryHref(
  locale: Locale,
  id: LandingExampleQueryId,
): string {
  const entry = LANDING_EXAMPLE_QUERIES.find((query) => query.id === id);
  return searchHref(locale, entry ? entry.params : {});
}

// ── Calls to action ─────────────────────────────────────────────────────────

/**
 * "Start free": sign-in with no destination, which lands a new member on
 * their dashboard. A signed-in member goes straight there.
 */
export function startFreeHref(locale: Locale, signedIn = false): string {
  // Prompt 64 P1-6: "Create an account" opens the account-creation view of
  // the magic-link form (the same link signs in or signs up).
  return signedIn
    ? prefixLocale(PREPKIT_PATHS.member, locale)
    : authFlowHref(locale, PREPKIT_PATHS.signIn, null, { create: "1" });
}

/** A destination behind sign-in, with the intent carried through `next`. */
export function gatedHref(
  locale: Locale,
  path: string,
  signedIn = false,
): string {
  const target = prefixLocale(path, locale);
  return signedIn ? target : authFlowHref(locale, PREPKIT_PATHS.signIn, target);
}

export function practiceCtaHref(
  locale: Locale,
  mode: InterviewMode,
  signedIn = false,
  options: { draft?: boolean } = {},
): string {
  return gatedHref(locale, practiceIntentPath(mode, options), signedIn);
}

// ── Browse ──────────────────────────────────────────────────────────────────

export const LANDING_BROWSE_TABS = [
  { id: "roles", facet: "role" },
  { id: "topics", facet: "topic" },
  { id: "languages", facet: "language" },
  { id: "companies", facet: "company" },
] as const satisfies readonly { id: string; facet: SearchFilterKey }[];

export type LandingBrowseTabId = (typeof LANDING_BROWSE_TABS)[number]["id"];

export type LandingBrowseTile = {
  value: string;
  count: number;
  href: string;
};

/** Most tiles a tab shows; the full list lives on the search page. */
export const LANDING_BROWSE_TILE_LIMIT = 12;

/**
 * Tiles for one browse tab, from live facet counts over approved listings.
 * Zero-count values never appear, so every tile opens a non-empty page.
 */
export function browseTiles(
  locale: Locale,
  facets: readonly { facet: string; value: string; count: number }[],
  facet: SearchFilterKey,
): LandingBrowseTile[] {
  return facets
    .filter((row) => row.facet === facet && row.count > 0)
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
    .slice(0, LANDING_BROWSE_TILE_LIMIT)
    .map((row) => ({
      value: row.value,
      count: row.count,
      href: searchHref(locale, { [facet]: row.value }),
    }));
}

/** Popular-search chips that would open a non-empty result page. */
export function liveExampleQueries(
  facets: readonly { facet: string; value: string; count: number }[],
): LandingExampleQueryId[] {
  return LANDING_EXAMPLE_QUERIES.filter((query) => {
    const entries = Object.entries(query.params) as [string, string][];
    return entries.every(([key, value]) =>
      key === "q"
        ? false
        : facets.some(
            (row) => row.facet === key && row.value === value && row.count > 0,
          ),
    );
  }).map((query) => query.id);
}

// ── Company policy preview ──────────────────────────────────────────────────

export type LandingPolicyStatus = (typeof ALLOWS_AI_VALUES)[number];
export type LandingPolicyVerification = (typeof VERIFICATION_STATUSES)[number];

export type LandingCompanyPolicy = {
  slug: string;
  name: string;
  /** Effective status: stale or unverified rows are shown as unknown. */
  status: LandingPolicyStatus;
  verification: LandingPolicyVerification;
  sourceUrl: string | null;
  /** ISO instants; formatted per locale at render time. */
  sourceDate: string | null;
  lastChecked: string | null;
  stale: boolean;
};

/** The directory rule for what a visitor may be told about a policy. */
export function effectivePolicyStatus(input: {
  allowsAI: LandingPolicyStatus;
  verificationStatus: LandingPolicyVerification;
  stale: boolean;
}): LandingPolicyStatus {
  return input.stale || input.verificationStatus === "unverified"
    ? "unknown"
    : input.allowsAI;
}

/** Only an http(s) source may be linked. */
export function safeExternalHref(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

export function formatLandingDate(
  locale: Locale,
  iso: string | null,
): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(date);
}

// ── Practice ────────────────────────────────────────────────────────────────

export const LANDING_PRACTICE_MODES = INTERVIEW_MODES;
export const RUBRIC_SCORE_MAX = 4;

type SampleRow = {
  criterion: (typeof RUBRIC_CRITERIA)[number];
  status: "assessed" | "not_assessed";
  score: 1 | 2 | 3 | 4 | null;
};

/**
 * Labeled sample reports, one per practice mode. Scores and evidence are
 * catalog copy marked "Sample"; the shape mirrors `interviewReport`,
 * including the explicit not-assessed state, so the format is honest.
 */
export const LANDING_SAMPLE_REPORTS = {
  technical: [
    { criterion: "correctness", status: "assessed", score: 4 },
    { criterion: "communication", status: "assessed", score: 3 },
    { criterion: "tradeoffs", status: "assessed", score: 3 },
    { criterion: "ai_fluency", status: "not_assessed", score: null },
  ],
  behavioral: [
    { criterion: "correctness", status: "not_assessed", score: null },
    { criterion: "communication", status: "assessed", score: 4 },
    { criterion: "tradeoffs", status: "assessed", score: 3 },
    { criterion: "ai_fluency", status: "not_assessed", score: null },
  ],
  system_design: [
    { criterion: "correctness", status: "assessed", score: 3 },
    { criterion: "communication", status: "assessed", score: 4 },
    { criterion: "tradeoffs", status: "not_assessed", score: null },
    { criterion: "ai_fluency", status: "not_assessed", score: null },
  ],
  genai: [
    { criterion: "correctness", status: "assessed", score: 3 },
    { criterion: "communication", status: "assessed", score: 3 },
    { criterion: "tradeoffs", status: "not_assessed", score: null },
    { criterion: "ai_fluency", status: "assessed", score: 4 },
  ],
} as const satisfies Record<(typeof INTERVIEW_MODES)[number], SampleRow[]>;

/** The hero frame replays the system design sample. */
export const LANDING_HERO_MODE = "system_design" as const;

/**
 * The first message a "try one question" draft becomes after sign-in. It
 * goes through the normal reserve and complete flow as a member turn, so no
 * interviewer turn is ever written that a provider did not produce.
 */
export type LandingPracticeDraft = {
  mode: InterviewMode;
  /**
   * Stable identity of the question, independent of its localized text:
   * `landing:<mode>` for a landing sample, or an approved question id.
   * Optional so drafts saved before prompt 61 still restore.
   */
  questionId?: string;
  question: string;
  answer: string;
};

export const LANDING_DRAFT_MAX_CHARS = 4000;

/** The stable question id of a landing sample question. */
export function landingQuestionId(mode: InterviewMode): `landing:${string}` {
  return `landing:${mode}`;
}

/**
 * Prompt 62 P1-6: the question a stored home draft answers. Drafts saved
 * before prompt 61 carry no id; they always came from the home page sample
 * for their mode.
 */
export function landingDraftQuestionId(draft: LandingPracticeDraft): string {
  return draft.questionId ?? landingQuestionId(draft.mode);
}

/**
 * True when a stored home draft answers the question and mode the practice
 * setup currently has, so it can be offered as is. Otherwise the page
 * labels it with its own question instead of implying it fits.
 */
export function landingDraftMatches(
  draft: LandingPracticeDraft,
  current: { mode: InterviewMode; questionId: string },
): boolean {
  return (
    draft.mode === current.mode &&
    landingDraftQuestionId(draft) === current.questionId
  );
}

const QUESTION_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isLandingPracticeDraft(
  value: unknown,
): value is LandingPracticeDraft {
  if (!value || typeof value !== "object") return false;
  const draft = value as Record<string, unknown>;
  return (
    typeof draft.mode === "string" &&
    (INTERVIEW_MODES as readonly string[]).includes(draft.mode) &&
    typeof draft.question === "string" &&
    draft.question.length > 0 &&
    draft.question.length <= 1000 &&
    typeof draft.answer === "string" &&
    draft.answer.trim().length > 0 &&
    draft.answer.length <= LANDING_DRAFT_MAX_CHARS &&
    (draft.questionId === undefined ||
      draft.questionId === landingQuestionId(draft.mode as InterviewMode) ||
      (typeof draft.questionId === "string" &&
        QUESTION_UUID.test(draft.questionId)))
  );
}

// ── FAQ ─────────────────────────────────────────────────────────────────────

/**
 * Objections first: cost, the provider key, how PrepKit differs, privacy,
 * live-interview use, and where the content comes from.
 */
export const LANDING_FAQ_IDS = [
  "isFree",
  "whyKey",
  "different",
  "privacy",
  "liveInterview",
  "whereFrom",
] as const;

export type LandingFaqId = (typeof LANDING_FAQ_IDS)[number];

/** The five the home page shows; /faq shows every entry. */
export const LANDING_TOP_FAQ_IDS = [
  "isFree",
  "whyKey",
  "liveInterview",
  "privacy",
  "different",
] as const satisfies readonly LandingFaqId[];

// ── Structured data ─────────────────────────────────────────────────────────

/** The real search route with the schema.org query placeholder. */
export function searchActionTarget(base: string, locale: Locale): string {
  return `${base}${prefixLocale(PREPKIT_PATHS.search, locale)}?q={search_term_string}`;
}
