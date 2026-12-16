// What a guide needs before it can be followed, and what the picker suggests now (prompt 71 P7.2, ported from Pulsy
// `lib/guide/preconditions.ts`). Both read only facts the server already sent: the feature switches and the page the
// member is on. A fact that is not known never blocks a guide.
import type { LiveGuideId } from "./ids";
import type { GuideFeatures } from "./topics";
import type { LiveGuide, LiveGuidePrecondition } from "./types";

export interface GuideFacts {
  features: GuideFeatures;
}

export function preconditionHolds(
  precondition: LiveGuidePrecondition,
  facts: GuideFacts,
): boolean {
  switch (precondition) {
    case "targetedPrep":
      return facts.features.targetedPrep === true;
  }
}

/** The first precondition the facts say is not met. */
export function failedPrecondition(
  guide: LiveGuide,
  facts: GuideFacts,
): LiveGuidePrecondition | null {
  for (const precondition of guide.preconditions ?? [])
    if (!preconditionHolds(precondition, facts)) return precondition;
  return null;
}

/** The guides that fit the page the member is on: by the path only, never by the page's own data. */
export const GUIDE_ROUTE_SUGGESTIONS: ReadonlyArray<{
  match: (pathname: string) => boolean;
  guides: readonly LiveGuideId[];
}> = [
  {
    match: (path) => path === "/search",
    guides: ["find-a-resource", "save-a-resource"],
  },
  {
    match: (path) => path.startsWith("/listings/"),
    guides: ["save-a-resource"],
  },
  {
    match: (path) => path === "/roadmaps/start",
    guides: ["choose-a-path"],
  },
  {
    match: (path) =>
      path.startsWith("/roadmaps") || path === "/member/progress",
    guides: ["track-a-roadmap-step", "choose-a-path"],
  },
  {
    match: (path) => path.startsWith("/questions/practice/flashcards"),
    guides: ["study-with-flashcards"],
  },
  {
    match: (path) => path.startsWith("/member/interviews"),
    guides: ["start-a-practice-session"],
  },
  {
    match: (path) => path.startsWith("/member/jobs"),
    guides: ["add-a-job"],
  },
  {
    match: (path) => path === "/member/privacy",
    guides: ["export-or-delete-your-data"],
  },
  { match: (path) => path === "/submit", guides: ["submit-a-resource"] },
];

/** What a new member does first, when the page suggests nothing. */
const FIRST_STEPS: readonly LiveGuideId[] = [
  "choose-a-path",
  "find-a-resource",
  "start-a-practice-session",
];

/**
 * At most three guides that fit now: the page's own first, then the first steps. Never a guide completed, blocked or
 * hidden.
 */
export function suggestGuides(
  facts: GuideFacts,
  available: Readonly<Partial<Record<LiveGuideId, LiveGuide>>>,
  completed: readonly LiveGuideId[],
  pathname?: string,
): LiveGuideId[] {
  const wanted: LiveGuideId[] = [];
  if (pathname)
    for (const entry of GUIDE_ROUTE_SUGGESTIONS)
      if (entry.match(pathname)) wanted.push(...entry.guides);
  wanted.push(...FIRST_STEPS);
  const out: LiveGuideId[] = [];
  for (const id of wanted) {
    const guide = available[id];
    if (
      !guide ||
      completed.includes(id) ||
      out.includes(id) ||
      failedPrecondition(guide, facts)
    )
      continue;
    out.push(id);
    if (out.length === 3) break;
  }
  return out;
}
