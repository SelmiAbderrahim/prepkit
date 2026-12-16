/**
 * Question index and practice handoff vocabulary (prompt 61 P2.3).
 *
 * Browser-safe, pure data and functions. Nothing here reads the database or
 * decides access: the server validates every value again before it uses it.
 *
 * Question to mode. A question has no mode column. Its practice mode comes
 * only from this explicit registry, keyed by the question's `topicId`.
 * `null` marks a topic as deliberately unmapped: its questions are left out
 * of every mode filter, and "Practice this" falls back to the mode picker.
 * The type below makes the registry exhaustive over `TOPIC_IDS`, and a test
 * checks it against the taxonomy fixture, so a new topic fails until an
 * editor classifies it.
 */
import { z } from "zod";

import type { QuestionData } from "./companies";
import { INTERVIEW_MODES } from "./interview";
import type { DIFFICULTY_LEVEL_IDS, TOPIC_IDS } from "./registries";

export type QuestionMode = (typeof INTERVIEW_MODES)[number];
type TopicId = (typeof TOPIC_IDS)[number];
type DifficultyId = (typeof DIFFICULTY_LEVEL_IDS)[number];

export const QUESTION_MODE_BY_TOPIC = {
  // Technical / coding: data structures and algorithms, SQL, concurrency and
  // object-oriented design.
  arrays: "technical",
  strings: "technical",
  "linked-lists": "technical",
  trees: "technical",
  graphs: "technical",
  heaps: "technical",
  recursion: "technical",
  backtracking: "technical",
  "binary-search": "technical",
  "sliding-window": "technical",
  "two-pointers": "technical",
  intervals: "technical",
  "dynamic-programming": "technical",
  stacks: "technical",
  greedy: "technical",
  mathematics: "technical",
  "bit-manipulation": "technical",
  sql: "technical",
  concurrency: "technical",
  "object-oriented-design": "technical",
  // Behavioral / STAR.
  behavioral: "behavioral",
  // System design.
  "system-design": "system_design",
  databases: "system_design",
  networking: "system_design",
  // Prompt 65: FDE case, decomposition and integration-design questions are
  // open design prompts with requirements, trade-offs and failure modes.
  "forward-deployed-engineering": "system_design",
  // GenAI system design.
  "ai-system-design": "genai",
  rag: "genai",
  llm: "genai",
  "agentic-systems": "genai",
  // Explicitly unmapped: guidance and policy topics, not interview prompts.
  "ai-coding": null,
  "ai-mock-interviewer-for-software-engineers": null,
  "ai-assisted-coding": null,
  "code-comprehension-round": null,
  "company-ai-use-policies": null,
  "practice-without-cheating": null,
  // 3x prompt 02: no reviewed security question set exists yet. Classify it
  // when a lawful question source is approved.
  security: null,
} as const satisfies Record<TopicId, QuestionMode | null>;

const MAPPED = QUESTION_MODE_BY_TOPIC as Record<string, QuestionMode | null>;

/** The practice mode of a topic, or `null` when it is unmapped or unknown. */
export function questionModeForTopic(topicId: string): QuestionMode | null {
  return Object.hasOwn(MAPPED, topicId) ? (MAPPED[topicId] ?? null) : null;
}

/** Every topic mapped to `mode`, in registry order. */
export function topicsForMode(mode: QuestionMode): string[] {
  return Object.entries(MAPPED)
    .filter(([, value]) => value === mode)
    .map(([topic]) => topic);
}

export function isQuestionTopic(value: string): value is TopicId {
  return Object.hasOwn(MAPPED, value);
}

const DIFFICULTIES: readonly string[] = ["easy", "medium", "hard"];
export function isQuestionDifficulty(value: string): value is DifficultyId {
  return DIFFICULTIES.includes(value);
}

export const QUESTION_INDEX_PAGE_SIZE = 24;
/** Deep offsets are refused; filters narrow the list instead. */
export const QUESTION_INDEX_MAX_PAGE = 100;
export const QUESTION_FILTER_KEYS = [
  "mode",
  "company",
  "difficulty",
  "topic",
] as const;
export type QuestionFilterKey = (typeof QUESTION_FILTER_KEYS)[number];

const companySlug = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

/** Validated index filters. Server inputs use the same schema, strictly. */
export const questionIndexFilters = z
  .object({
    mode: z.enum(INTERVIEW_MODES).optional(),
    company: companySlug.optional(),
    difficulty: z
      .string()
      .refine((value) => isQuestionDifficulty(value))
      .optional(),
    topic: z
      .string()
      .max(80)
      .refine((value) => isQuestionTopic(value))
      .optional(),
  })
  .strict();
export type QuestionIndexFilters = z.infer<typeof questionIndexFilters>;

/**
 * Prompt 62 P1-5: the practice picker narrows the catalog with a title
 * search. It is a catalog read option only, not an index URL filter, so the
 * public `/questions` URLs and their canonical forms stay unchanged.
 */
export const QUESTION_SEARCH_MAX = 120;
const questionSearch = z.string().trim().max(QUESTION_SEARCH_MAX);

/** Catalog read filters: the index filters plus an optional title search. */
export const questionCatalogFilters = questionIndexFilters
  .extend({ query: questionSearch.optional() })
  .strict();
export type QuestionCatalogFilters = z.infer<typeof questionCatalogFilters>;

export const questionCatalogInput = questionCatalogFilters
  .extend({
    page: z.number().int().min(1).max(QUESTION_INDEX_MAX_PAGE).default(1),
    /**
     * P1-5: return the page that holds this question (in the same filters
     * and order) instead of `page`, so a random pick can be shown in place.
     * An id outside the filters falls back to `page`.
     */
    around: z.string().uuid().optional(),
  })
  .strict();

export type ParsedQuestionIndexParams = {
  filters: QuestionIndexFilters;
  page: number;
  /** Parameter names that were present but not usable; shown, never echoed. */
  ignored: Array<QuestionFilterKey | "page">;
};

/**
 * Read the public index URL. A repeated, malformed, or unknown value is
 * dropped and named in `ignored`, so the page can say so. The raw value is
 * never rendered back. Unknown parameter names are ignored silently.
 */
export function parseQuestionIndexParams(
  params: Record<string, string | string[] | undefined>,
): ParsedQuestionIndexParams {
  const filters: QuestionIndexFilters = {};
  const ignored: ParsedQuestionIndexParams["ignored"] = [];
  for (const key of QUESTION_FILTER_KEYS) {
    const raw = params[key];
    if (raw === undefined || raw === "") continue;
    const parsed =
      typeof raw === "string"
        ? questionIndexFilters.shape[key].safeParse(raw)
        : null;
    if (parsed?.success && parsed.data !== undefined)
      Object.assign(filters, { [key]: parsed.data });
    else ignored.push(key);
  }
  let page = 1;
  const rawPage = params.page;
  if (rawPage !== undefined && rawPage !== "") {
    const value =
      typeof rawPage === "string" && /^\d{1,4}$/.test(rawPage)
        ? Number(rawPage)
        : Number.NaN;
    if (
      Number.isInteger(value) &&
      value >= 1 &&
      value <= QUESTION_INDEX_MAX_PAGE
    )
      page = value;
    else ignored.push("page");
  }
  return { filters, page, ignored };
}

export function hasQuestionFilters(filters: QuestionIndexFilters): boolean {
  return QUESTION_FILTER_KEYS.some((key) => filters[key] !== undefined);
}

/** Locale-less `/questions` URL for a filter set and page. */
export function questionIndexPath(
  filters: QuestionIndexFilters,
  page = 1,
): string {
  const query = new URLSearchParams();
  for (const key of QUESTION_FILTER_KEYS) {
    const value = filters[key];
    if (value) query.set(key, value);
  }
  if (page > 1) query.set("page", String(page));
  const text = query.toString();
  return `/questions${text ? `?${text}` : ""}`;
}

/**
 * Locale-less practice handoff for one catalog question. Only the slug and a
 * mapped mode enter the URL; the practice page re-validates both on the
 * server, and the sign-in return path keeps them as the practice intent.
 */
export function questionPracticePath(
  slug: string,
  mode: QuestionMode | null,
): string {
  const query = new URLSearchParams();
  if (mode) query.set("mode", mode);
  query.set("question", slug);
  return `/member/interviews?${query.toString()}`;
}

/**
 * One approved question as the public index shows it. The problem statement
 * stays on the original site, so the card carries the title, taxonomy, the
 * registry practice mode, companies backed by `prepkit_company_questions`
 * evidence, and the full source and license credit.
 */
export type CatalogQuestion = {
  id: string;
  slug: string;
  title: string;
  topicId: string;
  patternId: string;
  difficulty: string;
  mode: QuestionMode | null;
  externalUrl: string;
  license: string;
  sourceRepo: string;
  sourceCommit: string | null;
  lastSynced: string | null;
  attribution: QuestionData["attribution"];
  listMemberships: QuestionData["listMemberships"];
  companies: Array<{ slug: string; name: string }>;
};

/** A server-validated, approved, mode-mapped question passed to practice. */
export type PracticeQuestion = {
  id: string;
  slug: string;
  title: string;
  mode: QuestionMode;
  /**
   * Prompt 64 P1-1: a PrepKit original practice question. It opens the
   * session the same way, but is not a catalog row, so it is never sent as
   * the session's `questionId`.
   */
  origin?: "original";
};

/** Prompt 64 P1-1: the interviewer an original question's kind needs. */
export const ORIGINAL_KIND_MODE = {
  concept: "technical",
  coding: "technical",
  system_design: "system_design",
  behavioral: "behavioral",
  language: "technical",
} as const satisfies Record<string, QuestionMode>;

/**
 * An original question's mode: its topic's interviewer when the topic has
 * one (a GenAI topic opens GenAI system design), else its kind's.
 */
export function originalQuestionMode(
  kind: keyof typeof ORIGINAL_KIND_MODE,
  topicId: string,
): QuestionMode {
  const topic = questionModeForTopic(topicId);
  if (kind === "behavioral" || kind === "system_design")
    return topic === "genai" ? "genai" : ORIGINAL_KIND_MODE[kind];
  return topic ?? ORIGINAL_KIND_MODE[kind];
}

/** Why a `?question=` handoff could not preselect a question. */
export type PracticeQuestionNotice = "unavailable" | "unmapped";
