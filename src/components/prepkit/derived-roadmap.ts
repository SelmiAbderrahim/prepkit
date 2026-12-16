import { getTranslations } from "next-intl/server";

import type { Locale } from "@/lib/i18n/config";
import {
  derivedRoadmapNoteKey,
  derivedRoadmapSummary,
} from "@/lib/prepkit/derived-roadmap-text";

/**
 * Prompt 70 P3-3: a roadmap summary in the reader's language when PrepKit
 * wrote it, or the stored text marked as English source material.
 */
export async function roadmapSummary(
  locale: Locale,
  description: string,
): Promise<{ text: string; lang: "en" | undefined }> {
  const match = derivedRoadmapSummary(description);
  if (!match) return { text: description, lang: "en" };
  const t = await getTranslations({
    locale,
    namespace: "prepkit.attribution.derivedRoadmap",
  });
  // Literal keys, so the catalog reference audit can see each one.
  const text =
    match.key === "summaryFromFile"
      ? t("summaryFromFile", match.values)
      : t("summaryShareAlike", match.values);
  return { text, lang: undefined };
}

/** A derived roadmap's change note in the reader's language, else null. */
export async function roadmapChangeNote(
  locale: Locale,
  note: string | null | undefined,
): Promise<string | null> {
  const key = derivedRoadmapNoteKey(note);
  if (!key) return null;
  const t = await getTranslations({
    locale,
    namespace: "prepkit.attribution.derivedRoadmap",
  });
  return key === "noteTopics" ? t("noteTopics") : t("noteHeadings");
}
