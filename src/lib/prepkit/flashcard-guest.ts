/**
 * Prompt 68: flashcard marks kept in this browser for a guest. Only the
 * question slug, the mark, a count and the time are stored: no question
 * text and nothing secret-shaped. A malformed payload or an unknown version
 * is discarded (read as empty) and never sent. Nothing here talks to a
 * server; the member-initiated merge sends the entries to
 * `flashcards.mergeGuest`, and only a successful merge clears them.
 */
import { containsSecretShape } from "./anonymous-state";
import {
  FLASHCARD_MERGE_MAX,
  FLASHCARD_REVIEW_COUNT_MAX,
  FLASHCARD_STATUSES,
  type FlashcardGuestEntry,
  type FlashcardStatus,
} from "./flashcards";

export const FLASHCARD_GUEST_KEY = "prepkit:flashcards:v1";
export const FLASHCARD_GUEST_VERSION = 1;
/** Fired on `window` after this tab changes the stored marks. */
export const FLASHCARD_GUEST_EVENT = "prepkit:flashcards-change";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type FlashcardGuestRead =
  | { kind: "ready"; entries: FlashcardGuestEntry[] }
  /** Storage is blocked (private mode, policy, quota). */
  | { kind: "unavailable" };

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isFlashcardGuestEntry(
  value: unknown,
): value is FlashcardGuestEntry {
  return (
    isRecord(value) &&
    Object.keys(value).every((key) =>
      ["slug", "status", "reviewCount", "updatedAt"].includes(key),
    ) &&
    typeof value.slug === "string" &&
    value.slug.length <= 120 &&
    SLUG.test(value.slug) &&
    (FLASHCARD_STATUSES as readonly unknown[]).includes(value.status) &&
    Number.isInteger(value.reviewCount) &&
    (value.reviewCount as number) >= 0 &&
    (value.reviewCount as number) <= FLASHCARD_REVIEW_COUNT_MAX &&
    typeof value.updatedAt === "string" &&
    ISO.test(value.updatedAt) &&
    !Number.isNaN(Date.parse(value.updatedAt))
  );
}

/** The whole stored payload; anything else is discarded. */
export function parseFlashcardGuest(raw: string | null): FlashcardGuestEntry[] {
  if (raw === null || raw.length > 200_000 || containsSecretShape(raw))
    return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (
    !isRecord(value) ||
    value.version !== FLASHCARD_GUEST_VERSION ||
    !Array.isArray(value.entries) ||
    value.entries.length > FLASHCARD_MERGE_MAX ||
    !value.entries.every(isFlashcardGuestEntry) ||
    new Set(value.entries.map((entry) => entry.slug)).size !==
      value.entries.length
  )
    return [];
  return value.entries;
}

function storageOrNull(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function changed() {
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event(FLASHCARD_GUEST_EVENT));
}

export function readFlashcardGuest(
  storage?: StorageLike | null,
): FlashcardGuestRead {
  const target = storageOrNull(storage);
  if (!target) return { kind: "unavailable" };
  try {
    return {
      kind: "ready",
      entries: parseFlashcardGuest(target.getItem(FLASHCARD_GUEST_KEY)),
    };
  } catch {
    return { kind: "unavailable" };
  }
}

/** Entries after one mark: count + 1, newest time; oldest dropped at 500. */
export function withFlashcardMark(
  entries: readonly FlashcardGuestEntry[],
  slug: string,
  status: FlashcardStatus,
  now: Date,
): FlashcardGuestEntry[] {
  const previous = entries.find((entry) => entry.slug === slug);
  const next: FlashcardGuestEntry = {
    slug,
    status,
    reviewCount: Math.min(
      (previous?.reviewCount ?? 0) + 1,
      FLASHCARD_REVIEW_COUNT_MAX,
    ),
    updatedAt: now.toISOString(),
  };
  const rest = entries.filter((entry) => entry.slug !== slug);
  const kept = [...rest, next];
  if (kept.length <= FLASHCARD_MERGE_MAX) return kept;
  return [...rest]
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
    .slice(0, FLASHCARD_MERGE_MAX - 1)
    .concat(next);
}

export function writeFlashcardGuest(
  entries: readonly FlashcardGuestEntry[],
  storage?: StorageLike | null,
): boolean {
  const target = storageOrNull(storage);
  if (!target) return false;
  if (
    entries.length > FLASHCARD_MERGE_MAX ||
    !entries.every(isFlashcardGuestEntry)
  )
    return false;
  try {
    if (!entries.length) target.removeItem(FLASHCARD_GUEST_KEY);
    else
      target.setItem(
        FLASHCARD_GUEST_KEY,
        JSON.stringify({ version: FLASHCARD_GUEST_VERSION, entries }),
      );
  } catch {
    return false;
  }
  changed();
  return true;
}

/** Called only after the server accepted a merge. */
export function clearFlashcardGuest(storage?: StorageLike | null): boolean {
  return writeFlashcardGuest([], storage);
}

/**
 * Stable idempotency key for one payload, so a double click or a second
 * tab replays the recorded merge instead of writing again.
 */
export function flashcardMergeRequestId(
  entries: readonly FlashcardGuestEntry[],
): string {
  const text = JSON.stringify(
    [...entries]
      .map(
        (entry) =>
          `${entry.slug}:${entry.status}:${entry.reviewCount}:${entry.updatedAt}`,
      )
      .sort(),
  );
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ code, 0x5bd1e995) >>> 0;
  }
  return `flashcard-merge-${a.toString(16).padStart(8, "0")}${b
    .toString(16)
    .padStart(8, "0")}`;
}
