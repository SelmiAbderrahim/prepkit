import { readFileSync } from "node:fs";

import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import {
  derivedRoadmapNoteKey,
  derivedRoadmapSummary,
} from "./derived-roadmap-text";
import { INGESTION_SOURCES } from "./ingestion";

const locales = ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"] as const;
const catalog = (locale: string) =>
  JSON.parse(readFileSync(`messages/${locale}.json`, "utf8"));

// The exact sentences `ingestion-parsers.ts` stores on derived roadmaps.
const FROM_FILE =
  "A roadmap derived from “Data Engineering Roadmap” by DataBurst (roadmap.yaml). Topic names and structure come from the source; step summaries are written by PrepKit.";
const SHARE_ALIKE =
  "A share-alike roadmap derived from “Coding Interview University” by John Washam, licensed under CC BY-SA 4.0. Section and topic names come from the source; step summaries are written by PrepKit and are also CC BY-SA 4.0.";

describe("PrepKit-written roadmap sentences (prompt 70 P3-3)", () => {
  it("matches the stored parser sentences and nothing else", () => {
    const parsers = readFileSync(
      "src/lib/prepkit/ingestion-parsers.ts",
      "utf8",
    );
    expect(parsers).toContain(
      "Topic names and structure come from the source; step summaries are written by PrepKit.",
    );
    expect(parsers).toContain(
      "Section and topic names come from the source; step summaries are written by PrepKit and are also CC BY-SA 4.0.",
    );
    expect(derivedRoadmapSummary(FROM_FILE)).toEqual({
      key: "summaryFromFile",
      values: {
        work: "Data Engineering Roadmap",
        creator: "DataBurst",
        path: "roadmap.yaml",
      },
    });
    expect(derivedRoadmapSummary(SHARE_ALIKE)?.key).toBe("summaryShareAlike");
    expect(derivedRoadmapSummary("A PrepKit path for SRE interviews.")).toBe(
      null,
    );
    expect(derivedRoadmapSummary(`${FROM_FILE} Edited.`)).toBe(null);
    expect(
      derivedRoadmapNoteKey(
        INGESTION_SOURCES["data-engineering-roadmap"].modificationNote,
      ),
    ).toBe("noteTopics");
    expect(
      derivedRoadmapNoteKey(
        INGESTION_SOURCES["coding-interview-university"].modificationNote,
      ),
    ).toBe("noteHeadings");
    expect(derivedRoadmapNoteKey("Some other note.")).toBe(null);
  });

  it("renders English identical to the stored text", () => {
    const t = createTranslator({
      locale: "en",
      messages: catalog("en"),
      namespace: "prepkit.attribution.derivedRoadmap",
    });
    const fromFile = derivedRoadmapSummary(FROM_FILE)!;
    expect(t(fromFile.key, fromFile.values as never)).toBe(FROM_FILE);
    const share = derivedRoadmapSummary(SHARE_ALIKE)!;
    expect(t(share.key, share.values as never)).toBe(SHARE_ALIKE);
    expect(t("noteTopics")).toBe(
      INGESTION_SOURCES["data-engineering-roadmap"].modificationNote,
    );
    expect(t("noteHeadings")).toBe(
      INGESTION_SOURCES["coding-interview-university"].modificationNote,
    );
  });

  it.each(locales.filter((locale) => locale !== "en"))(
    "%s: translates the sentences and keeps names, file and license",
    (locale) => {
      const t = createTranslator({
        locale,
        messages: catalog(locale),
        namespace: "prepkit.attribution.derivedRoadmap",
      });
      const fromFile = derivedRoadmapSummary(FROM_FILE)!;
      const text = t(fromFile.key, fromFile.values as never);
      expect(text).not.toBe(FROM_FILE);
      expect(text).toContain("Data Engineering Roadmap");
      expect(text).toContain("DataBurst");
      expect(text).toContain("roadmap.yaml");
      expect(text).toContain("PrepKit");
      const share = derivedRoadmapSummary(SHARE_ALIKE)!;
      expect(t(share.key, share.values as never)).toContain("CC BY-SA 4.0");
      expect(t("noteTopics")).not.toBe(
        INGESTION_SOURCES["data-engineering-roadmap"].modificationNote,
      );
    },
  );
});
