import { describe, expect, it } from "vitest";

import { INGESTION_SOURCES } from "./ingestion";
import { modificationNoteFor } from "./modification-notes";

const primer = INGESTION_SOURCES["system-design-primer"].modificationNote;
const handbook = INGESTION_SOURCES["tech-interview-handbook"].modificationNote;

describe("modification note by record type (prompt 64 P1-4)", () => {
  it("shows a deck the deck sentence and an exercise the exercise sentence", () => {
    const deck = modificationNoteFor(primer, { kind: "listing", type: "tool" });
    const exercise = modificationNoteFor(primer, {
      kind: "listing",
      type: "resource",
    });
    expect(deck).toMatch(/Anki deck/);
    expect(deck).not.toMatch(/exercise/);
    expect(exercise).toMatch(/exercise title/);
    expect(exercise).not.toMatch(/Anki/);
  });

  it("shows a handbook guide the guide sentence and a question the Grind 75 sentence", () => {
    const guide = modificationNoteFor(handbook, {
      kind: "listing",
      type: "resource",
    });
    const question = modificationNoteFor(handbook, { kind: "question" });
    expect(guide).toMatch(/guide's title/);
    expect(guide).not.toMatch(/Grind 75|LeetCode/);
    expect(question).toMatch(/Grind 75 question title/);
    expect(question).not.toMatch(/guide/);
  });

  it("keeps every other note, and any note without a record kind, as stored", () => {
    const other = INGESTION_SOURCES["engineering-playbook"].modificationNote;
    expect(
      modificationNoteFor(other, { kind: "listing", type: "course" }),
    ).toBe(other);
    expect(modificationNoteFor(primer)).toBe(primer);
    expect(modificationNoteFor(null, { kind: "question" })).toBeNull();
  });
});
