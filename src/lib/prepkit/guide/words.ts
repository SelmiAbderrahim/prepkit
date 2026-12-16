// The guide's words (prompt 71 P7.2, ported from Pulsy `lib/guide/words.ts` to next-intl): one namespace,
// `prepkit.guide`, outside every page's client catalog. The lazy host fetches it when the picker first opens, when a
// guide starts or resumes, and the palette's "Guides" group fetches it when it first opens. The public help pages read
// the same keys on the server. These helpers return message keys; the card renders them with `t.rich`.
import type { GuideTopicId, LiveGuideId } from "./ids";
import {
  type GuideSearchOptions,
  type GuideUnsupportedId,
  guideSearchIgnoreList,
} from "./search";
import type { GuideGroup } from "./topics";
import type { LiveGuideStep } from "./types";

/** The namespace of every guide word. */
export const GUIDE_NAMESPACE = "prepkit.guide";

/**
 * A full catalog key (`prepkit.guide.…`) as a key under the guide namespace. Registries keep the full key so the
 * catalog reference check can see every lookup.
 */
export function guideKey(full: `prepkit.guide.${string}`): string {
  return full.slice(GUIDE_NAMESPACE.length + 1);
}

/** The part of a next-intl translator these helpers use. */
export interface GuideTranslator {
  (key: string, values?: Record<string, string | number>): string;
  has(key: string): boolean;
}

export function guideTopicTitleKey(id: GuideTopicId): string {
  return `topics.${id}.title`;
}

export function guideTopicTitle(t: GuideTranslator, id: GuideTopicId): string {
  return t(guideTopicTitleKey(id));
}

export function guideTopicSummary(
  t: GuideTranslator,
  id: GuideTopicId,
): string {
  return t(`topics.${id}.summary`);
}

/** The words a topic is found by, besides its title: one comma-separated line per language (`،` in Arabic, `、` in Chinese and Japanese). */
export function guideTopicKeywords(
  t: GuideTranslator,
  id: GuideTopicId,
): string[] {
  return splitList(t(`topics.${id}.keywords`));
}

export function guideGroupName(t: GuideTranslator, group: GuideGroup): string {
  return t(`groups.${group}`);
}

function splitList(line: string): string[] {
  return line
    .split(/[,،、，]/)
    .map((word) => word.trim())
    .filter(Boolean);
}

/**
 * A live step's title and sentence keys: its written step's, or the live guide's own sentence where the written one
 * does not fit a card (`topics.<guide>.live.<step>`).
 */
export function guideStepKeys(
  t: GuideTranslator,
  guide: LiveGuideId,
  step: LiveGuideStep,
): { title: string; text: string } {
  const base = `topics.${guide}.steps.${step.topicStep}`;
  const own = `topics.${guide}.live.${step.id}`;
  return { title: `${base}.title`, text: t.has(own) ? own : `${base}.text` };
}

/** The done card's line key: the topic's result sentence. */
export function guideResultKey(
  t: GuideTranslator,
  guide: LiveGuideId,
): string | null {
  const key = `topics.${guide}.result`;
  return t.has(key) ? key : null;
}

/** The pages a step's route is known by, for the away card (`screens.<name>`). */
const SCREENS: ReadonlyArray<
  readonly [RegExp, `prepkit.guide.screens.${string}`]
> = [
  [/^\/search(?:\?|$)/, "prepkit.guide.screens.search"],
  [/^\/listings\//, "prepkit.guide.screens.listing"],
  [/^\/roadmaps\/start(?:\?|$)/, "prepkit.guide.screens.pathPicker"],
  [/^\/roadmaps\/[^/?]+/, "prepkit.guide.screens.roadmap"],
  [/^\/roadmaps(?:\?|$)/, "prepkit.guide.screens.roadmaps"],
  [/^\/questions\/practice\/flashcards/, "prepkit.guide.screens.flashcards"],
  [/^\/submit(?:\?|$)/, "prepkit.guide.screens.submit"],
  [/^\/member\/saved/, "prepkit.guide.screens.saved"],
  [/^\/member\/progress/, "prepkit.guide.screens.progress"],
  [/^\/member\/interviews/, "prepkit.guide.screens.practice"],
  [/^\/member\/jobs/, "prepkit.guide.screens.jobs"],
  [/^\/member\/privacy/, "prepkit.guide.screens.privacy"],
  [/^\/member\/settings/, "prepkit.guide.screens.settings"],
  [/^\/member(?:\?|$)/, "prepkit.guide.screens.overview"],
];

/** The name of a step's screen for the away card, by its route; `null` when it has none. */
export function guideScreenName(
  t: GuideTranslator,
  route: string | undefined,
): string | null {
  if (!route) return null;
  const key = SCREENS.find(([pattern]) => pattern.test(route))?.[1];
  return key ? t(guideKey(key)) : null;
}

/** The search's words in the reader's language: its filler words and the terms of what PrepKit does not do. */
export function guideSearchOptions(t: GuideTranslator): GuideSearchOptions & {
  unsupportedTerms: (id: GuideUnsupportedId) => string[];
} {
  return {
    ignore: guideSearchIgnoreList(t("search.ignore")),
    unsupportedTerms: (id) =>
      guideSearchIgnoreList(t(`search.unsupported.${id}.terms`)),
  };
}

/** "⌘K" on an Apple platform, "Ctrl K" elsewhere. */
export function guideSearchShortcut(
  platform: string = typeof navigator === "undefined"
    ? ""
    : ((navigator as Navigator & { userAgentData?: { platform?: string } })
        .userAgentData?.platform ??
      navigator.platform ??
      ""),
): string {
  return /mac|iphone|ipad|ipod/i.test(platform) ? "⌘K" : "Ctrl K";
}
