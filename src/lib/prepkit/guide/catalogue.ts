// Every live guide, by id (prompt 71 P7.3, ported from Pulsy `lib/guide/catalogue.ts`). Each guide is one file of
// `guides/`, named by its id. The lazy bundle holds this module; the entry never imports it. A guide gated by a
// feature switch is left out while the switch is off.
import type { LiveGuideId } from "./ids";
import { preconditionHolds } from "./preconditions";
import type { GuideFeatures } from "./topics";
import type { LiveGuide } from "./types";

import { addAJob } from "./guides/add-a-job";
import { chooseAPath } from "./guides/choose-a-path";
import { exportOrDeleteYourData } from "./guides/export-or-delete-your-data";
import { findAResource } from "./guides/find-a-resource";
import { saveAResource } from "./guides/save-a-resource";
import { startAPracticeSession } from "./guides/start-a-practice-session";
import { studyWithFlashcards } from "./guides/study-with-flashcards";
import { submitAResource } from "./guides/submit-a-resource";
import { trackARoadmapStep } from "./guides/track-a-roadmap-step";

/** Each file's guide, by the file's name: a test holds every file to one guide whose id is its name. */
export const LIVE_GUIDE_FILES: Readonly<Record<string, LiveGuide>> = {
  "add-a-job": addAJob,
  "choose-a-path": chooseAPath,
  "export-or-delete-your-data": exportOrDeleteYourData,
  "find-a-resource": findAResource,
  "save-a-resource": saveAResource,
  "start-a-practice-session": startAPracticeSession,
  "study-with-flashcards": studyWithFlashcards,
  "submit-a-resource": submitAResource,
  "track-a-roadmap-step": trackARoadmapStep,
};

export const LIVE_GUIDES: Readonly<Partial<Record<LiveGuideId, LiveGuide>>> =
  Object.fromEntries(
    Object.values(LIVE_GUIDE_FILES).map((guide) => [guide.id, guide]),
  );

/** The guides this deployment offers: a guide whose switch is off is hidden, never shown blocked. */
export function liveGuidesFor(
  features: GuideFeatures,
): Readonly<Partial<Record<LiveGuideId, LiveGuide>>> {
  return Object.fromEntries(
    Object.entries(LIVE_GUIDES).filter(([, guide]) =>
      (guide?.preconditions ?? []).every((precondition) =>
        preconditionHolds(precondition, { features }),
      ),
    ),
  );
}
