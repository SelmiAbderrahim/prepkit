import { describe, expect, it, vi } from "vitest";

import {
  FLASHCARD_GUEST_EVENT,
  FLASHCARD_GUEST_KEY,
  clearFlashcardGuest,
  flashcardMergeRequestId,
  parseFlashcardGuest,
  readFlashcardGuest,
  withFlashcardMark,
  writeFlashcardGuest,
} from "./flashcard-guest";
import {
  FLASHCARD_MERGE_MAX,
  type FlashcardGuestEntry,
  orderDeck,
  sessionSummary,
} from "./flashcards";

/** Prompt 68: the guest flashcard store and the pure deck rules. */
function memory() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}
const at = (minute: number) =>
  new Date(Date.UTC(2026, 11, 13, 10, minute)).toISOString();
const entry = (
  slug: string,
  status: "known" | "review" = "known",
  minute = 0,
): FlashcardGuestEntry => ({
  slug,
  status,
  reviewCount: 1,
  updatedAt: at(minute),
});

describe("flashcard guest store", () => {
  it("round-trips a versioned payload under prepkit:flashcards:v1", () => {
    const storage = memory();
    const listener = vi.fn();
    window.addEventListener(FLASHCARD_GUEST_EVENT, listener);
    expect(
      writeFlashcardGuest([entry("a"), entry("b", "review")], storage),
    ).toBe(true);
    window.removeEventListener(FLASHCARD_GUEST_EVENT, listener);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.values.get(FLASHCARD_GUEST_KEY) ?? "")).toEqual({
      version: 1,
      entries: [entry("a"), entry("b", "review")],
    });
    expect(readFlashcardGuest(storage)).toEqual({
      kind: "ready",
      entries: [entry("a"), entry("b", "review")],
    });
  });

  it.each([
    ["malformed JSON", "{"],
    ["an unknown version", JSON.stringify({ version: 2, entries: [] })],
    ["no version", JSON.stringify({ entries: [entry("a")] })],
    [
      "an extra field (question text)",
      JSON.stringify({
        version: 1,
        entries: [{ ...entry("a"), prompt: "Explain the GIL" }],
      }),
    ],
    [
      "a bad status",
      JSON.stringify({
        version: 1,
        entries: [{ ...entry("a"), status: "maybe" }],
      }),
    ],
    [
      "a bad slug",
      JSON.stringify({
        version: 1,
        entries: [{ ...entry("a"), slug: "../x" }],
      }),
    ],
    [
      "a duplicate slug",
      JSON.stringify({ version: 1, entries: [entry("a"), entry("a")] }),
    ],
    [
      "something secret-shaped",
      JSON.stringify({
        version: 1,
        entries: [{ ...entry("a"), slug: "sk-abcdefghijklmnopqrstuvwxyz" }],
      }),
    ],
    [
      "too many entries",
      JSON.stringify({
        version: 1,
        entries: Array.from({ length: FLASHCARD_MERGE_MAX + 1 }, (_, i) =>
          entry(`q-${i}`),
        ),
      }),
    ],
  ])("discards %s and never returns it", (_label, raw) => {
    expect(parseFlashcardGuest(raw)).toEqual([]);
  });

  it("refuses to write an invalid entry and reports blocked storage", () => {
    const storage = memory();
    expect(
      writeFlashcardGuest([{ ...entry("a"), reviewCount: -1 }], storage),
    ).toBe(false);
    expect(storage.values.size).toBe(0);
    const blocked = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {},
    };
    expect(readFlashcardGuest(blocked)).toEqual({ kind: "unavailable" });
    expect(writeFlashcardGuest([entry("a")], blocked)).toBe(false);
    expect(readFlashcardGuest(null)).toEqual({ kind: "unavailable" });
  });

  it("counts marks, keeps the newest time and caps at 500 by dropping the oldest", () => {
    const first = withFlashcardMark([], "a", "review", new Date(at(1)));
    const second = withFlashcardMark(first, "a", "known", new Date(at(2)));
    expect(second).toEqual([
      { slug: "a", status: "known", reviewCount: 2, updatedAt: at(2) },
    ]);
    const full = Array.from({ length: FLASHCARD_MERGE_MAX }, (_, i) => ({
      ...entry(`q-${i}`),
      updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
    }));
    const capped = withFlashcardMark(full, "new", "review", new Date(at(5)));
    expect(capped).toHaveLength(FLASHCARD_MERGE_MAX);
    expect(capped.map((item) => item.slug)).not.toContain("q-0");
    expect(capped.at(-1)?.slug).toBe("new");
  });

  it("clears only through clearFlashcardGuest", () => {
    const storage = memory();
    writeFlashcardGuest([entry("a")], storage);
    expect(clearFlashcardGuest(storage)).toBe(true);
    expect(storage.values.has(FLASHCARD_GUEST_KEY)).toBe(false);
  });

  it("derives a stable merge request id from the payload", () => {
    const a = flashcardMergeRequestId([entry("a"), entry("b")]);
    expect(a).toMatch(/^flashcard-merge-[0-9a-f]{16}$/);
    expect(flashcardMergeRequestId([entry("b"), entry("a")])).toBe(a);
    expect(
      flashcardMergeRequestId([entry("a", "review"), entry("b")]),
    ).not.toBe(a);
  });
});

describe("flashcard deck rules", () => {
  const cards = ["u1", "k1", "r1", "u2", "r2", "k2"].map((slug) => ({ slug }));

  it("orders review cards first, then unseen, then known", () => {
    const marks = new Map([
      ["k1", { status: "known" as const, updatedAt: at(1) }],
      ["k2", { status: "known" as const, updatedAt: at(0) }],
      ["r1", { status: "review" as const, updatedAt: at(5) }],
      ["r2", { status: "review" as const, updatedAt: at(3) }],
    ]);
    expect(orderDeck(cards, marks).map((card) => card.slug)).toEqual([
      "r2",
      "r1",
      "u1",
      "u2",
      "k2",
      "k1",
    ]);
    expect(orderDeck(cards, new Map()).map((card) => card.slug)).toEqual(
      cards.map((card) => card.slug),
    );
  });

  it("summarizes only this session's marks", () => {
    expect(
      sessionSummary(
        new Map([
          ["a", "known"],
          ["b", "review"],
          ["c", "known"],
        ]),
      ),
    ).toEqual({ known: 2, review: 1 });
    expect(sessionSummary(new Map())).toEqual({ known: 0, review: 0 });
  });
});
