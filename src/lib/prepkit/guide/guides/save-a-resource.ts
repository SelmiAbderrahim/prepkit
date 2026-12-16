import type { LiveGuide } from "../types";

/** Open a resource, save it (the member's write, proved by its success), then find it in Saved. */
export const saveAResource: LiveGuide = {
  id: "save-a-resource",
  keywords: ["favorite", "bookmark", "save"],
  next: "track-a-roadmap-step",
  steps: [
    {
      id: "open",
      topicStep: "open",
      target: "search.results",
      route: "/search",
      advanceOn: { type: "route", match: "/listings/:slug" },
    },
    {
      id: "save",
      topicStep: "save",
      target: "listing.save",
      route: "/listings/:slug",
      commit: true,
      advanceOn: { type: "done", signal: "favorite-saved" },
      // Already saved: the step is done, never pressed again (that would unsave).
      doneWhen: "listing.saved",
    },
    {
      id: "go",
      topicStep: "saved",
      advanceOn: { type: "route", match: "/member/saved" },
      nextAction: "navigate",
    },
    {
      id: "saved",
      topicStep: "saved",
      target: "saved.list",
      route: "/member/saved",
      advanceOn: { type: "manual" },
    },
  ],
};
