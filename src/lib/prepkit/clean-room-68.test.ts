import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { locales } from "@/lib/seo/site";

/**
 * Prompt 68 clean-room guard. The path picker, starter tracks and
 * flashcards are original PrepKit features built only from PrepKit's own
 * reviewed data. No file this prompt adds, and no copy or data this prompt
 * adds to an existing file, may name or reuse the permanently link-only
 * roadmap source or its repositories. The terms are assembled here so this
 * file does not match itself.
 */
const FORBIDDEN = [
  ["roadmap", "sh"].join("."),
  ["developer", "roadmap"].join("-"),
  ["nil", "build"].join(""),
].map((term) => new RegExp(term.replace(".", "\\."), "i"));

/** Every file prompt 68 adds (listed explicitly; update when adding one). */
const ADDED_FILES = [
  "data/prepkit-seed/roadmap-starter.json",
  "drizzle/0041_prepkit_starter_flashcards.sql",
  "scripts/prepkit-seed/roadmap-starter.ts",
  "src/app/[locale]/(prepkit)/(directory)/questions/practice/flashcards/flashcards-route.test.tsx",
  "src/app/[locale]/(prepkit)/(directory)/questions/practice/flashcards/page.tsx",
  "src/app/[locale]/(prepkit)/(directory)/roadmaps/start/page.tsx",
  "src/app/[locale]/(prepkit)/(directory)/roadmaps/start/start-route.test.tsx",
  "src/components/prepkit/detail/starter-path.test.tsx",
  "src/components/prepkit/flashcards/flashcard-deck.test.tsx",
  "src/components/prepkit/flashcards/flashcard-deck.tsx",
  "src/components/prepkit/flashcards/flashcards-page.tsx",
  "src/components/prepkit/path-picker/path-picker-page.tsx",
  "src/lib/prepkit/flashcard-guest.test.ts",
  "src/lib/prepkit/flashcard-guest.ts",
  "src/lib/prepkit/flashcards.ts",
  "src/lib/prepkit/path-picker.test.ts",
  "src/lib/prepkit/path-picker.ts",
  "src/lib/prepkit/roadmap-starter.test.ts",
  "src/lib/prepkit/roadmap-starter.ts",
  "src/lib/prepkit/roadmap-timeline-starter.test.ts",
  "src/server/db/prepkit-flashcards.integration.test.ts",
  "src/server/db/prepkit-roadmap-starter.integration.test.ts",
  "src/server/prepkit/flashcards.ts",
  "src/server/trpc/routers/flashcards.test.ts",
  "src/server/trpc/routers/flashcards.ts",
  "e2e/prepkit-68-path-picker.spec.ts",
  "e2e/prepkit-68-starter-track.spec.ts",
  "e2e/prepkit-68-flashcards.spec.ts",
];

/**
 * Existing files prompt 68 changes whose earlier lines already name the
 * source on purpose (the licensing guard fixtures and the license
 * explanation in the catalogs). Only the additions are checked there.
 */
const PRE_EXISTING_ALLOWLIST = [
  "src/components/prepkit/detail/roadmap-checklist.test.tsx",
  "src/components/prepkit/directory-page.test.tsx",
  "messages/*.json (outside the prompt 68 namespaces)",
];

const offending = (text: string) =>
  FORBIDDEN.filter((pattern) => pattern.test(text)).map(String);

describe("prompt 68 clean-room guard", () => {
  it.each(ADDED_FILES)(
    "%s never names the link-only roadmap source",
    (file) => {
      expect(offending(readFileSync(file, "utf8"))).toEqual([]);
    },
  );

  it.each(locales)(
    "the %s catalog's prompt 68 copy never names or compares with it",
    (locale) => {
      const catalog = JSON.parse(
        readFileSync(`messages/${locale}.json`, "utf8"),
      ) as {
        prepkit: {
          pathPicker: unknown;
          flashcards: unknown;
          detail: { timeline: Record<string, unknown> };
        };
        errors: Record<string, unknown>;
      };
      const timeline = catalog.prepkit.detail.timeline;
      const added = {
        pathPicker: catalog.prepkit.pathPicker,
        flashcards: catalog.prepkit.flashcards,
        starter: [
          "pathLegend",
          "starterPath",
          "fullPath",
          "starterBadge",
          "starterAnnounce",
          "fullAnnounce",
          "starterHint",
          "starterHintNoHours",
          "starterProgress",
        ].map((key) => timeline[key]),
        errors: [
          catalog.errors.flashcardValidation,
          catalog.errors.flashcardNotFound,
          catalog.errors.flashcardConflict,
        ],
      };
      expect(added.pathPicker).toBeTruthy();
      expect(added.flashcards).toBeTruthy();
      expect(added.starter.every(Boolean)).toBe(true);
      expect(offending(JSON.stringify(added))).toEqual([]);
    },
  );

  it("keeps the allowlist to pre-existing guard and fixture files only", () => {
    expect(PRE_EXISTING_ALLOWLIST).toHaveLength(3);
    for (const file of ADDED_FILES)
      expect(PRE_EXISTING_ALLOWLIST).not.toContain(file);
  });

  it("starts every starter track only from PrepKit-written definitions", () => {
    const starter = JSON.parse(
      readFileSync("data/prepkit-seed/roadmap-starter.json", "utf8"),
    ) as { roadmaps: { slug: string }[] };
    const definitions = JSON.parse(
      readFileSync("data/prepkit-seed/roadmap-definitions.json", "utf8"),
    ) as { roadmaps: { slug: string; origin: string }[] };
    const origin = new Map(
      definitions.roadmaps.map((roadmap) => [roadmap.slug, roadmap.origin]),
    );
    for (const entry of starter.roadmaps)
      expect(origin.get(entry.slug)).toBe("original");
  });
});
