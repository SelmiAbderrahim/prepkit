/** An index the surrounding code already bounds: a miss is a bug, never a guide state. */
function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("guide: index out of range");
  return value;
}
// Prompt 71 P7.2, ported from Pulsy `lib/guide/search.ts`. The guides' search: one pure matcher for the picker and
// the Cmd/Ctrl+K "Guides" group.
// Every typed word must match a word of the guide's title or keywords exactly, as its start, or within a few edits,
// folded the same way on both sides (`guideSearchFold`). Question and filler words of the reader's language
// (`prepkit.guide.search.ignore`) are left out, so "how do I add a monitor" reads as "add monitor" (ticket 21 of 2026-12-09).

/**
 * A typed word of at least this many letters may be one edit away from the guide's word (a letter wrong, missing,
 * added, or two neighbouring letters swapped); a shorter one matches exactly or as a start only. Four, so "alrt",
 * "sttus" and "emial" find what "monitr" finds (ticket 21).
 */
export const GUIDE_SEARCH_NEAR_ONE_FROM = 4;

/** A typed word of at least this many letters may be two edits away. */
export const GUIDE_SEARCH_NEAR_TWO_FROM = 8;

/** How a typed word matched, best first. */
export type GuideSearchRank = "exact" | "prefix" | "near";

const RANK_ORDER: Record<GuideSearchRank, number> = {
  exact: 0,
  prefix: 1,
  near: 2,
};

/** The text a guide is found by. */
export interface GuideSearchable {
  title: string;
  keywords: readonly string[];
}

export interface GuideSearchOptions {
  /** Words the search leaves out of the query (`guide:search.ignore`, one comma-separated line per language). */
  ignore?: readonly string[];
}

/** The `<ui>ns:key</ui>` marker, removed before a text is folded. */
const UI_MARKER = /<\/?ui>/g;

/**
 * A text as the search compares it: markers removed, lower case, accents, Arabic vowel marks and the tatweel taken
 * away, alef with hamza or madda read as a plain alef, white space made single.
 */
export function guideSearchFold(text: string): string {
  return text
    .replace(UI_MARKER, "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\u0640/g, "")
    .replace(/[أإآ]/g, "ا")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function tolerance(length: number): number {
  if (length >= GUIDE_SEARCH_NEAR_TWO_FROM) return 2;
  if (length >= GUIDE_SEARCH_NEAR_ONE_FROM) return 1;
  return 0;
}

/** The folded words of a query, its filler words left out: letters and digits, cut at spaces and punctuation (the Arabic comma included). */
export function guideSearchWords(
  query: string,
  options: GuideSearchOptions = {},
): string[] {
  const words = wordsOf(query);
  if (!options.ignore || options.ignore.length === 0) return words;
  const ignore = new Set(options.ignore.flatMap(wordsOf));
  return words.filter((word) => !ignore.has(word));
}

/** The filler words of a language from its comma-separated line (`,` or `،`). */
export function guideSearchIgnoreList(line: string): string[] {
  return line
    .split(/[,،、，]/)
    .map((word) => word.trim())
    .filter(Boolean);
}

function wordsOf(text: string): string[] {
  return guideSearchFold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

// Arabic joins the article, and a preposition before it, to the word: "المراقب" is found by "مراقب" and the reverse.
// و, ب, ف or ك before the article ال, the article alone, or لل; at least two letters left.
const ARABIC_ARTICLE = /^(?:[وبفك]?ال|لل)(?=[ء-ي]{2})/;

function variants(word: string): string[] {
  const bare = word.replace(ARABIC_ARTICLE, "");
  return bare === word ? [word] : [word, bare];
}

/**
 * The optimal string alignment distance (Levenshtein with a swap of two neighbouring letters as one edit), counted in
 * characters, stopping once it passes `max` (answers `max + 1` then).
 */
export function guideSearchDistance(a: string, b: string, max: number): number {
  const s = [...a];
  const t = [...b];
  if (Math.abs(s.length - t.length) > max) return max + 1;
  let before: number[] = [];
  let previous = Array.from({ length: t.length + 1 }, (_, j) => j);
  for (let i = 1; i <= s.length; i += 1) {
    const current = [i];
    let lowest = i;
    for (let j = 1; j <= t.length; j += 1) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      let value = Math.min(
        must(previous[j]) + 1,
        must(current[j - 1]) + 1,
        must(previous[j - 1]) + cost,
      );
      if (i > 1 && j > 1 && s[i - 1] === t[j - 2] && s[i - 2] === t[j - 1])
        value = Math.min(value, must(before[j - 2]) + 1);
      current.push(value);
      lowest = Math.min(lowest, value);
    }
    if (lowest > max) return max + 1;
    before = previous;
    previous = current;
  }
  return Math.min(must(previous[t.length]), max + 1);
}

function rankWord(
  typed: string,
  words: readonly string[],
): GuideSearchRank | null {
  let best: GuideSearchRank | null = null;
  for (const typedVariant of variants(typed)) {
    const letters = [...typedVariant].length;
    const allowed = tolerance(letters);
    for (const word of words) {
      for (const candidate of variants(word)) {
        if (candidate === typedVariant) return "exact";
        if (candidate.startsWith(typedVariant)) {
          best = "prefix";
          continue;
        }
        if (best !== null || allowed === 0) continue;
        // Near the whole word, or near its start of the same length (a word still being typed).
        const start = [...candidate].slice(0, letters).join("");
        if (
          guideSearchDistance(typedVariant, candidate, allowed) <= allowed ||
          guideSearchDistance(typedVariant, start, allowed) <= allowed
        )
          best = "near";
      }
    }
  }
  return best;
}

/** How a guide matches a query: its worst word rank, and how well its title matched (higher is better). */
export interface GuideSearchMatch {
  rank: GuideSearchRank;
  title: number;
  /** How many typed words matched at all (for the closest guides when nothing matches every word). */
  words: number;
}

const TITLE_WEIGHT: Record<GuideSearchRank, number> = {
  exact: 3,
  prefix: 2,
  near: 1,
};

function better(
  a: GuideSearchRank | null,
  b: GuideSearchRank | null,
): GuideSearchRank | null {
  if (a === null) return b;
  if (b === null) return a;
  return RANK_ORDER[a] <= RANK_ORDER[b] ? a : b;
}

/**
 * How a guide matches a query: the worst rank of its typed words, each at its best, and the title's share; `null` when
 * a typed word matches nothing. An empty query matches every guide exactly.
 */
export function guideSearchMatch(
  query: string,
  title: string,
  keywords: readonly string[],
  options: GuideSearchOptions = {},
): GuideSearchMatch | null {
  const typed = guideSearchWords(query, options);
  if (typed.length === 0) return { rank: "exact", title: 0, words: 0 };
  const inTitle = wordsOf(title);
  const inKeywords = wordsOf(keywords.join(" "));
  let worst: GuideSearchRank = "exact";
  let titleScore = 0;
  for (const word of typed) {
    const fromTitle = rankWord(word, inTitle);
    const rank = better(fromTitle, rankWord(word, inKeywords));
    if (rank === null) return null;
    if (RANK_ORDER[rank] > RANK_ORDER[worst]) worst = rank;
    if (fromTitle !== null) titleScore += TITLE_WEIGHT[fromTitle];
  }
  return { rank: worst, title: titleScore, words: typed.length };
}

/** The worst rank of a guide's match, or `null` (see `guideSearchMatch`). */
export function guideSearchRank(
  query: string,
  title: string,
  keywords: readonly string[],
  options: GuideSearchOptions = {},
): GuideSearchRank | null {
  return guideSearchMatch(query, title, keywords, options)?.rank ?? null;
}

/**
 * The guides a query finds, best first: whole-word matches, then a word's start, then the near ones; within a rank the
 * guide whose title matched more; then the given order (ticket 21: "sla" finds the SLA report before Slack).
 */
export function searchGuides<T extends GuideSearchable>(
  rows: readonly T[],
  query: string,
  options: GuideSearchOptions = {},
): T[] {
  if (guideSearchWords(query, options).length === 0) return [...rows];
  return rows
    .map((row, at) => ({
      row,
      at,
      match: guideSearchMatch(query, row.title, row.keywords, options),
    }))
    .filter(
      (entry): entry is { row: T; at: number; match: GuideSearchMatch } =>
        entry.match !== null,
    )
    .sort(
      (a, b) =>
        RANK_ORDER[a.match.rank] - RANK_ORDER[b.match.rank] ||
        b.match.title - a.match.title ||
        a.at - b.at,
    )
    .map((entry) => entry.row);
}

/** When nothing matches every word: the guides that match most of the words, at most `limit`, for the empty state. */
export function closestGuides<T extends GuideSearchable>(
  rows: readonly T[],
  query: string,
  options: GuideSearchOptions = {},
  limit = 3,
): T[] {
  const typed = guideSearchWords(query, options);
  if (typed.length === 0) return [];
  return rows
    .map((row, at) => {
      const words = wordsOf([row.title, ...row.keywords].join(" "));
      const hits = typed.filter(
        (word) => rankWord(word, words) !== null,
      ).length;
      return { row, at, hits };
    })
    .filter((entry) => entry.hits > 0)
    .sort((a, b) => b.hits - a.hits || a.at - b.at)
    .slice(0, limit)
    .map((entry) => entry.row);
}

/**
 * What PrepKit does not do (decision 10 in Pulsy): a closed list, each with its honest sentence
 * (`prepkit.guide.search.unsupported.<id>`) and the nearest real guide. PrepKit's interviewer is a text practice tool,
 * never a live interview copilot, and it has no voice mode.
 */
export const GUIDE_UNSUPPORTED = [
  { id: "copilot", guide: "start-a-practice-session" },
  { id: "voice", guide: "start-a-practice-session" },
] as const;

export type GuideUnsupportedId = (typeof GUIDE_UNSUPPORTED)[number]["id"];

/**
 * The unsupported subjects a query names: a term (one or more words, from its language's list) whose words all are typed
 * words, each the same word after folding.
 */
export function guideUnsupportedIn(
  query: string,
  terms: (id: GuideUnsupportedId) => readonly string[],
): GuideUnsupportedId[] {
  const typed = new Set(wordsOf(query));
  if (typed.size === 0) return [];
  return GUIDE_UNSUPPORTED.filter((entry) =>
    terms(entry.id).some((term) => {
      const words = wordsOf(term);
      return words.length > 0 && words.every((word) => typed.has(word));
    }),
  ).map((entry) => entry.id);
}
