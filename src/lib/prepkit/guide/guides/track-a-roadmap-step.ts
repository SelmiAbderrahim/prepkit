import type { LiveGuide } from "../types";

/** Open a roadmap, open its next step, mark it done (the member's write), then see it in Progress. */
export const trackARoadmapStep: LiveGuide = {
  id: "track-a-roadmap-step",
  keywords: ["roadmap", "progress", "step", "done"],
  next: "study-with-flashcards",
  steps: [
    {
      id: "open",
      topicStep: "open",
      target: "roadmaps.list",
      route: "/roadmaps",
      advanceOn: { type: "route", match: "/roadmaps/:slug" },
    },
    {
      id: "continue",
      topicStep: "continue",
      target: "roadmap.continue",
      route: "/roadmaps/:slug",
      advanceOn: { type: "appear", target: "roadmap.mark-done" },
      nextAction: "click-target",
      optional: true,
    },
    {
      id: "mark",
      topicStep: "mark",
      target: "roadmap.mark-done",
      route: "/roadmaps/:slug",
      commit: true,
      advanceOn: { type: "done", signal: "roadmap-step-tracked" },
    },
    {
      id: "go",
      topicStep: "progress",
      advanceOn: { type: "route", match: "/member/progress" },
      nextAction: "navigate",
    },
    {
      id: "progress",
      topicStep: "progress",
      target: "progress.summary",
      route: "/member/progress",
      advanceOn: { type: "manual" },
    },
  ],
};
