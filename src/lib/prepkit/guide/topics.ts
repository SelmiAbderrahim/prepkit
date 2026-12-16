// The help pages' one registry (prompt 71 P7.5, ported from Pulsy `lib/guide/topics.ts`): every topic, its group,
// its ordered written steps, the topics around it, the PrepKit page the task begins on and the day it was last
// checked against the app. It drives the public `/help` pages, the live guides, the picker, the palette and the
// sitemap. The ids are held equal to `ids.ts` by a test; the words live in `prepkit.guide.topics.<id>`.
import type { PrepkitFeature } from "@/lib/prepkit/features";
import type { GuideTopicId } from "./ids";

export const GUIDE_GROUPS = [
  "start",
  "directory",
  "progress",
  "practice",
  "account",
] as const;
export type GuideGroup = (typeof GUIDE_GROUPS)[number];

export interface GuideTopic {
  /** The English slug: `/help/<id>`. */
  id: GuideTopicId;
  group: GuideGroup;
  /** Written step ids, lower-case kebab-case: the keys of `topics.<id>.steps.<step>` and their `#step-<id>` anchors. */
  steps: readonly string[];
  /** Topics to read next. */
  related: readonly GuideTopicId[];
  /** Where the task begins: a PrepKit path without the locale prefix. */
  start: string;
  /** The day the topic was last checked against the app (ISO date). */
  updatedOn: string;
  /** Exists only while this `PREPKIT_FEATURE_*` switch is on. */
  feature?: PrepkitFeature;
}

const CHECKED = "2026-12-14";

const ALL: readonly GuideTopic[] = [
  // Start
  {
    id: "let-the-app-guide-you",
    group: "start",
    steps: ["launcher", "pick", "follow", "stop", "hide"],
    related: ["choose-a-path", "find-a-resource"],
    start: "/member",
    updatedOn: CHECKED,
  },
  {
    id: "choose-a-path",
    group: "start",
    steps: ["answer", "result", "open"],
    related: ["track-a-roadmap-step", "find-a-resource"],
    start: "/roadmaps/start",
    updatedOn: CHECKED,
  },
  // Directory
  {
    id: "find-a-resource",
    group: "directory",
    steps: ["field", "filters", "results"],
    related: ["save-a-resource", "submit-a-resource"],
    start: "/search",
    updatedOn: CHECKED,
  },
  {
    id: "save-a-resource",
    group: "directory",
    steps: ["open", "save", "saved"],
    related: ["find-a-resource", "track-a-roadmap-step"],
    start: "/search",
    updatedOn: CHECKED,
  },
  {
    id: "submit-a-resource",
    group: "directory",
    steps: ["url", "details", "send", "status"],
    related: ["find-a-resource", "save-a-resource"],
    start: "/submit",
    updatedOn: CHECKED,
  },
  // Progress
  {
    id: "track-a-roadmap-step",
    group: "progress",
    steps: ["open", "continue", "mark", "progress"],
    related: ["choose-a-path", "study-with-flashcards"],
    start: "/roadmaps",
    updatedOn: CHECKED,
  },
  {
    id: "study-with-flashcards",
    group: "progress",
    steps: ["card", "flip", "mark"],
    related: ["track-a-roadmap-step", "start-a-practice-session"],
    start: "/questions/practice/flashcards",
    updatedOn: CHECKED,
  },
  // Practice
  {
    id: "start-a-practice-session",
    group: "practice",
    steps: ["question", "settings", "model", "key", "start"],
    related: ["add-a-job", "track-a-roadmap-step"],
    start: "/member/interviews",
    updatedOn: CHECKED,
  },
  {
    id: "add-a-job",
    group: "practice",
    steps: ["post", "brief", "review", "consent"],
    related: ["start-a-practice-session", "track-a-roadmap-step"],
    start: "/member/jobs/new",
    updatedOn: CHECKED,
    feature: "targetedPrep",
  },
  // Account
  {
    id: "export-or-delete-your-data",
    group: "account",
    steps: ["export", "delete"],
    related: ["save-a-resource", "let-the-app-guide-you"],
    start: "/member/privacy",
    updatedOn: CHECKED,
  },
];

/** Every topic, switches ignored: what the tests and the word checks read. */
export const GUIDE_TOPICS_ALL: readonly GuideTopic[] = ALL;

/** The switches a topic list reads. Anything not listed is off. */
export type GuideFeatures = Partial<Record<PrepkitFeature, boolean>>;

/** The topics of this deployment: a feature-gated topic exists only while its switch is on. */
export function guideTopicsFor(features: GuideFeatures): readonly GuideTopic[] {
  return ALL.filter(
    (topic) => !topic.feature || features[topic.feature] === true,
  );
}

export function guideTopicById(
  id: string,
  features: GuideFeatures,
): GuideTopic | undefined {
  return guideTopicsFor(features).find((topic) => topic.id === id);
}

/** The public page of a topic, without the locale prefix. */
export function guideTopicPath(id: GuideTopicId): string {
  return `/help/${id}`;
}

export const GUIDE_INDEX_PATH = "/help";
