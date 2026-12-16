import type { LiveGuide } from "../types";

/** Answer the path picker's questions, read the suggestion, then open its roadmap. Nothing is stored. */
export const chooseAPath: LiveGuide = {
  id: "choose-a-path",
  keywords: ["path", "role", "roadmap", "start"],
  next: "track-a-roadmap-step",
  steps: [
    {
      id: "answer",
      topicStep: "answer",
      target: "path.form",
      route: "/roadmaps/start",
      advanceOn: { type: "appear", target: "path.result" },
    },
    {
      id: "result",
      topicStep: "result",
      target: "path.result",
      route: "/roadmaps/start",
      advanceOn: { type: "manual" },
    },
    {
      id: "open",
      topicStep: "open",
      target: "path.suggestion",
      route: "/roadmaps/start",
      advanceOn: { type: "route", match: "/roadmaps/:slug" },
    },
  ],
};
