import { INGESTION_SOURCES } from "./ingestion";

/**
 * Prompt 70 P3-3: the sentences PrepKit wrote about a derived roadmap (who
 * wrote the step summaries, that linked works are separate and not copied)
 * are stored in English on the record, as provenance. Pages show them from
 * catalog keys in the reader's language, chosen by matching the stored text
 * exactly; anything else (a source's own text, an edited note) shows as
 * stored, in its source language. Work and creator names keep their spelling.
 */
export type DerivedRoadmapSummary =
  | {
      key: "summaryFromFile";
      values: { work: string; creator: string; path: string };
    }
  | { key: "summaryShareAlike"; values: { work: string; creator: string } };

const FROM_FILE =
  /^A roadmap derived from “(.+)” by (.+) \(([^()]+)\)\. Topic names and structure come from the source; step summaries are written by PrepKit\.$/;
const SHARE_ALIKE =
  /^A share-alike roadmap derived from “(.+)” by (.+), licensed under CC BY-SA 4\.0\. Section and topic names come from the source; step summaries are written by PrepKit and are also CC BY-SA 4\.0\.$/;

export function derivedRoadmapSummary(
  description: string | null | undefined,
): DerivedRoadmapSummary | null {
  if (!description) return null;
  const file = FROM_FILE.exec(description);
  if (file)
    return {
      key: "summaryFromFile",
      values: {
        work: file[1] as string,
        creator: file[2] as string,
        path: file[3] as string,
      },
    };
  const share = SHARE_ALIKE.exec(description);
  if (share)
    return {
      key: "summaryShareAlike",
      values: { work: share[1] as string, creator: share[2] as string },
    };
  return null;
}

/** Stored roadmap change notes with a catalog translation. */
const NOTE_KEYS: Record<string, "noteTopics" | "noteHeadings"> = {
  [INGESTION_SOURCES["data-engineering-roadmap"].modificationNote]:
    "noteTopics",
  [INGESTION_SOURCES["coding-interview-university"].modificationNote]:
    "noteHeadings",
};

export function derivedRoadmapNoteKey(
  note: string | null | undefined,
): "noteTopics" | "noteHeadings" | null {
  return (note && NOTE_KEYS[note]) || null;
}
