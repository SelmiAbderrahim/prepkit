import type { OriginalQuestion } from "@/lib/prepkit/original-questions";
import { locales } from "@/lib/seo/site";

/** A valid synthetic PrepKit original question; no external content. */
export function fixtureQuestion(
  slug: string,
  overrides: Partial<OriginalQuestion> = {},
  title = `Fixture question ${slug}`,
): OriginalQuestion {
  const copy = (locale: string) => ({
    title: `${title} ${locale}`,
    prompt: `Explain, for fixture ${slug} in ${locale}, how you would approach this deterministic synthetic practice prompt.`,
    hints: [
      "Start with the inputs and outputs.",
      "Consider the edge cases next.",
    ],
    goodAnswerOutline: [
      "States the constraints clearly.",
      "Chooses a fitting approach and says why.",
      "Gives time and space complexity.",
    ],
    pitfalls: ["Ignores empty input.", "Forgets to test the boundary."],
    followUps: ["How would this change at scale?"],
  });
  return {
    slug,
    kind: "concept",
    topicId: "trees",
    patternId: "trees",
    languageId: null,
    roleIds: ["software-engineer"],
    difficulty: "medium",
    snippet: null,
    copies: Object.fromEntries(locales.map((locale) => [locale, copy(locale)])),
    reviewedAt: "2026-12-09T00:00:00.000Z",
    ...overrides,
  };
}
