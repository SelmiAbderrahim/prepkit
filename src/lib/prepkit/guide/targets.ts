// Every target of the live guide (prompt 71 P7.3, ported from Pulsy `lib/guide/targets.ts`): the name a real
// component carries as `data-guide="<area>.<meaning>"`, and its kind. A name is added here first, then put on the
// component with `guideTarget('<name>')`. A test fails on a name no guide uses and on a step that names a target this
// list does not hold. Controls rendered twice share one name; the first visible wins.
import { GUIDE_ATTRIBUTE } from "./entry";
import type { LiveGuideTargetKind } from "./types";

export const LIVE_GUIDE_TARGETS = {
  // Search (`/search`).
  "search.field": "field",
  "search.filters": "region",
  "search.filters-open": "open",
  "search.results": "region",
  // A listing's page and the member's saved list.
  "listing.save": "commit",
  "listing.saved": "region",
  "saved.list": "region",
  // Roadmaps and progress.
  "roadmaps.list": "region",
  "roadmap.continue": "open",
  "roadmap.mark-done": "commit",
  "progress.summary": "region",
  // The path picker (`/roadmaps/start`).
  "path.form": "region",
  "path.result": "region",
  "path.suggestion": "region",
  // Practice setup (`/member/interviews`). `practice.key` frames the key area: the guide never focuses, reads or
  // fills what is inside it (`data-guide-hands-off`).
  "practice.question": "region",
  "practice.settings": "region",
  "practice.model": "region",
  "practice.key": "region",
  "practice.review": "region",
  // Privacy (`/member/privacy`): the guide stops before the delete confirmation.
  "privacy.export": "commit",
  "privacy.delete": "region",
  // Submit a resource (`/submit`).
  "submit.url": "field",
  "submit.title": "field",
  "submit.send": "commit",
  "submit.sent": "region",
  // Flashcards (`/questions/practice/flashcards`).
  "flashcards.card": "region",
  "flashcards.flip": "open",
  "flashcards.mark": "commit",
  // Targeted job preparation (`/member/jobs/new`). `job.brief-action` holds the key area too: hands off.
  "job.post": "field",
  "job.brief-action": "region",
  "job.brief": "region",
  "job.consent": "commit",
} as const satisfies Record<string, LiveGuideTargetKind>;

export type LiveGuideTarget = keyof typeof LIVE_GUIDE_TARGETS;

/**
 * The targets a page draws only once a write has succeeded: the `appear` of one of them is proof of success, so it may
 * end a commit step. A target on the page before the action is never on this list.
 */
export const LIVE_GUIDE_SUCCESS_TARGETS = [
  "submit.sent",
] as const satisfies readonly LiveGuideTarget[];
export type LiveGuideSuccessTarget =
  (typeof LIVE_GUIDE_SUCCESS_TARGETS)[number];

export function isLiveGuideSuccessTarget(
  name: unknown,
): name is LiveGuideSuccessTarget {
  return (LIVE_GUIDE_SUCCESS_TARGETS as readonly unknown[]).includes(name);
}

/** Lower-case kebab-case segments joined by dots, at least two: `<area>.<meaning>`. */
export const LIVE_GUIDE_TARGET_NAME =
  /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)+$/;

export function isLiveGuideTarget(name: unknown): name is LiveGuideTarget {
  return (
    typeof name === "string" &&
    Object.prototype.hasOwnProperty.call(LIVE_GUIDE_TARGETS, name)
  );
}

export function liveGuideTargetKind(
  name: LiveGuideTarget,
): LiveGuideTargetKind {
  return LIVE_GUIDE_TARGETS[name];
}

/** The CSS selector of a target. */
export function liveGuideSelector(name: LiveGuideTarget): string {
  return `[${GUIDE_ATTRIBUTE}="${name}"]`;
}
