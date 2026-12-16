/** @vitest-environment node */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { EDITORIAL_LOCALES } from "./listing-editorial";

const PROMPT_04_SOURCES = new Set(
  JSON.parse(
    readFileSync("data/prepkit-seed/listing-acquisition.json", "utf8"),
  ).entries.map(
    (entry: { sourceId: string; sourceKey: string }) =>
      `${entry.sourceId}:${entry.sourceKey}`,
  ) as string[],
);

const EDITORIAL = JSON.parse(
  readFileSync("data/prepkit-seed/listing-editorial.json", "utf8"),
) as {
  entries: Array<{
    sourceId: string;
    sourceKey: string;
    editorial: {
      locales: Record<
        (typeof EDITORIAL_LOCALES)[number],
        {
          summary: string;
          coverage: string[];
        }
      >;
    };
  }>;
};

const PROMPT_04_ENTRIES = EDITORIAL.entries.filter((entry) =>
  PROMPT_04_SOURCES.has(`${entry.sourceId}:${entry.sourceKey}`),
);

// Per-locale joiner tokens of the stored summaries.
const JOINERS: Record<(typeof EDITORIAL_LOCALES)[number], string> = {
  en: "; ",
  es: "; ",
  fr: " ; ",
  de: "; ",
  ar: "؛ ",
  ru: "; ",
  zh: "；",
  ja: "、",
};

// TERM_LABELS prefixes that the summary generator must strip before joining.
const TERM_PREFIXES: Record<(typeof EDITORIAL_LOCALES)[number], string> = {
  en: "Study topic: ",
  es: "Tema de estudio: ",
  fr: "Sujet à étudier : ",
  de: "Lernthema: ",
  ar: "موضوع للدراسة: ",
  ru: "Тема для изучения: ",
  zh: "学习主题：",
  ja: "学習項目：",
};

describe("prompt 05 label-form summary generator", () => {
  it("publishes every reviewed prompt 04 listing with eight-locale editorial", () => {
    expect(PROMPT_04_ENTRIES.length).toBe(PROMPT_04_SOURCES.size);
    expect(PROMPT_04_ENTRIES.length).toBeGreaterThan(0);
    for (const entry of PROMPT_04_ENTRIES)
      expect(Object.keys(entry.editorial.locales).sort()).toEqual(
        [...EDITORIAL_LOCALES].sort(),
      );
  });

  it.each(EDITORIAL_LOCALES)(
    "strips the term-label prefix from the %s summary while retaining it in the coverage list",
    (locale) => {
      const prefix = TERM_PREFIXES[locale];
      let examined = 0;
      for (const entry of PROMPT_04_ENTRIES) {
        const { summary, coverage } = entry.editorial.locales[locale];
        expect(summary.includes(prefix.trim())).toBe(false);
        for (const label of coverage)
          if (label.startsWith(prefix)) {
            const term = label.slice(prefix.length);
            if (term)
              expect(summary.includes(term)).toBe(
                // The summary caps at three topics, so a fourth-term coverage
                // may be absent from the sentence.
                coverage
                  .slice(0, 3)
                  .some((row) => row.includes(term)),
              );
            examined++;
          }
      }
      // Several prompt 04 entries use PROPER_TERMS, so each locale has coverage.
      expect(examined).toBeGreaterThan(0);
    },
  );

  it.each(EDITORIAL_LOCALES)(
    "joins at most three coverage labels with the %s locale joiner",
    (locale) => {
      const joiner = JOINERS[locale];
      for (const entry of PROMPT_04_ENTRIES) {
        const { summary, coverage } = entry.editorial.locales[locale];
        const topics = coverage.slice(0, 3);
        const occurrences = topics.length <= 1 ? 0 : topics.length - 1;
        const foundJoinerCount = summary.split(joiner).length - 1;
        expect(foundJoinerCount).toBeGreaterThanOrEqual(occurrences);
        if (coverage.length > 3) {
          const fourth = coverage[3];
          if (fourth && !fourth.startsWith(TERM_PREFIXES[locale]))
            expect(summary.includes(fourth)).toBe(false);
        }
      }
    },
  );
});
