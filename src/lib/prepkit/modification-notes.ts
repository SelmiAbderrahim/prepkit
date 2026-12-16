import { INGESTION_SOURCES } from "./ingestion";

/**
 * Prompt 64 P1-4: the "Changes" line a record shows, chosen by what the
 * record is.
 *
 * Two sources store one combined note on every record they produce: the
 * System Design Primer (exercise READMEs and Anki decks) and the Tech
 * Interview Handbook (Grind 75 questions and handbook guides). A deck then
 * read "PrepKit selected exercise titles…", and a guide "PrepKit kept only
 * Grind 75 question titles…". The stored note stays on the record for
 * provenance, takedown and correction jobs; the page shows the sentence of
 * that note that describes this kind of record. Every other note shows as
 * stored.
 */
export type NoteRecordKind = "listing" | "question";

const PRIMER = INGESTION_SOURCES["system-design-primer"].modificationNote;
const HANDBOOK = INGESTION_SOURCES["tech-interview-handbook"].modificationNote;

const NOTES: Record<
  string,
  (kind: NoteRecordKind, type: string | null) => string
> = {
  [PRIMER]: (kind, type) =>
    kind === "listing" && type === "tool"
      ? "PrepKit lists this Anki deck by name and links to it; the deck contents are not copied."
      : "PrepKit kept the exercise title and shortened its opening paragraph, removing Markdown, code, and images. The rest of the exercise and its linked material are not copied.",
  [HANDBOOK]: (kind) =>
    kind === "question"
      ? "PrepKit kept only the Grind 75 question title, difficulty, topic, and LeetCode link. The weekly schedule, durations, and ordering are not copied, and no LeetCode problem text is stored."
      : "PrepKit kept the guide's title and a shortened summary; the guide body, question lists, images, and links are not copied.",
};

export function modificationNoteFor(
  note: string | null | undefined,
  record?: { kind: NoteRecordKind; type?: string | null },
): string | null {
  if (!note) return null;
  const pick = record ? NOTES[note] : undefined;
  return pick && record ? pick(record.kind, record.type ?? null) : note;
}
