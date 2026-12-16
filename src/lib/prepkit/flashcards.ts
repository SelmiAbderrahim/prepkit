/**
 * Prompt 68: question flashcards over PrepKit-written practice questions.
 * Browser-safe constants, types and the pure deck rules shared by the page,
 * the client deck, the guest store and the server. Flashcards are free for
 * everyone; a mark is the member's own self-assessment, never a measurement.
 */
import { ORIGINAL_QUESTION_INDEX_PATH } from "./original-question-index";

export const FLASHCARDS_PATH = `${ORIGINAL_QUESTION_INDEX_PATH}/flashcards`;
export const FLASHCARD_STATUSES = ["known", "review"] as const;
export type FlashcardStatus = (typeof FLASHCARD_STATUSES)[number];
/** Cards in one session. */
export const FLASHCARD_DECK_SIZE = 30;
/** Slugs per `flashcards.progress` read. */
export const FLASHCARD_PROGRESS_MAX = 60;
/** Entries in one guest store and one merge. */
export const FLASHCARD_MERGE_MAX = 500;
export const FLASHCARD_REVIEW_COUNT_MAX = 100_000;

export type FlashcardGuestEntry = {
  slug: string;
  status: FlashcardStatus;
  reviewCount: number;
  /** ISO time of the last mark on this device. */
  updatedAt: string;
};

export type FlashcardMark = {
  status: FlashcardStatus;
  updatedAt: string;
};

/**
 * Session order: cards marked "Review again" first (oldest mark first),
 * then cards never marked (in the server's order), then "Got it" cards
 * (oldest mark first). Stable and deterministic for the same inputs.
 */
export function orderDeck<T extends { slug: string }>(
  cards: readonly T[],
  marks: ReadonlyMap<string, FlashcardMark>,
): T[] {
  const rank = (card: T) => {
    const mark = marks.get(card.slug);
    return mark ? (mark.status === "review" ? 0 : 2) : 1;
  };
  return cards
    .map((card, index) => ({ card, index }))
    .sort((a, b) => {
      const byRank = rank(a.card) - rank(b.card);
      if (byRank) return byRank;
      const left = marks.get(a.card.slug)?.updatedAt ?? "";
      const right = marks.get(b.card.slug)?.updatedAt ?? "";
      if (left !== right) return left < right ? -1 : 1;
      return a.index - b.index;
    })
    .map((entry) => entry.card);
}

/** Counts for the end-of-deck summary, from this session's marks only. */
export function sessionSummary(session: ReadonlyMap<string, FlashcardStatus>): {
  known: number;
  review: number;
} {
  let known = 0;
  let review = 0;
  for (const status of session.values())
    if (status === "known") known += 1;
    else review += 1;
  return { known, review };
}
