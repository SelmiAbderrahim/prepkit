import type { LiveGuide } from "../types";

/** Search the directory, narrow it with filters, then read the results. Nothing is written. */
export const findAResource: LiveGuide = {
  id: "find-a-resource",
  keywords: ["search", "filter", "resource"],
  next: "save-a-resource",
  steps: [
    {
      id: "field",
      topicStep: "field",
      target: "search.field",
      route: "/search",
      advanceOn: { type: "value", valid: "filled" },
      keyboard: true,
    },
    {
      id: "filters",
      topicStep: "filters",
      target: "search.filters",
      opener: "search.filters-open",
      route: "/search",
      advanceOn: { type: "manual" },
      passWhenAbsent: true,
    },
    {
      id: "results",
      topicStep: "results",
      target: "search.results",
      route: "/search",
      advanceOn: { type: "manual" },
    },
  ],
};
