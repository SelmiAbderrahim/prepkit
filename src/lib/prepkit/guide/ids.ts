/**
 * Prompt 71 P7.1: the closed lists of the public how-to pages (`/help`) and
 * of the in-app live guide ("Guide me"), ported from Pulsy
 * `packages/db/src/schema/guide-ids.ts` with PrepKit ids.
 *
 * Pure and import-free: the server validates `guide.complete` with these
 * ids, and the topic registry (`topics.ts`) is held equal to them by a test.
 */

/** Every help topic, by its English slug, in the order the index lists them. */
export const GUIDE_TOPIC_IDS = [
  // Start
  "let-the-app-guide-you",
  "choose-a-path",
  // Directory
  "find-a-resource",
  "save-a-resource",
  "submit-a-resource",
  // Progress
  "track-a-roadmap-step",
  "study-with-flashcards",
  // Practice
  "start-a-practice-session",
  "add-a-job",
  // Account
  "export-or-delete-your-data",
] as const;
export type GuideTopicId = (typeof GUIDE_TOPIC_IDS)[number];

/** The topics without a live guide, each with its reason. */
export const GUIDE_TOPICS_WITHOUT_LIVE_GUIDE = {
  "let-the-app-guide-you": "It is the topic about the live guide itself.",
} as const satisfies Partial<Record<GuideTopicId, string>>;

type WithoutLiveGuide = keyof typeof GUIDE_TOPICS_WITHOUT_LIVE_GUIDE;

/** The topics that have a live guide, in the index's order. */
export const LIVE_GUIDE_IDS = [
  "find-a-resource",
  "save-a-resource",
  "track-a-roadmap-step",
  "choose-a-path",
  "start-a-practice-session",
  "export-or-delete-your-data",
  "submit-a-resource",
  "study-with-flashcards",
  "add-a-job",
] as const satisfies readonly Exclude<GuideTopicId, WithoutLiveGuide>[];
export type LiveGuideId = (typeof LIVE_GUIDE_IDS)[number];

/** Where a live guide was started from. */
export const GUIDE_START_SOURCES = [
  "picker",
  "suggestion",
  "search",
  "deep_link",
  "next",
  "resume",
  "help",
  "overview",
] as const;
export type GuideStartSource = (typeof GUIDE_START_SOURCES)[number];

/** The query parameter of the deep link `/<locale>/member?guide=<id>`. */
export const GUIDE_QUERY_PARAM = "guide";

export function isGuideTopicId(value: unknown): value is GuideTopicId {
  return (
    typeof value === "string" &&
    (GUIDE_TOPIC_IDS as readonly string[]).includes(value)
  );
}

export function isLiveGuideId(value: unknown): value is LiveGuideId {
  return (
    typeof value === "string" &&
    (LIVE_GUIDE_IDS as readonly string[]).includes(value)
  );
}

/** Whether a value has the shape of a guide id (a short kebab-case slug). */
export function hasGuideIdShape(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 80 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
  );
}
