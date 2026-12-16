import type { LiveGuide } from "../types";

/** Fill the submission form and send it (the member's write, proved by its success), then read its status link. */
export const submitAResource: LiveGuide = {
  id: "submit-a-resource",
  keywords: ["submit", "suggest", "add", "resource"],
  next: "find-a-resource",
  steps: [
    {
      id: "url",
      topicStep: "url",
      target: "submit.url",
      route: "/submit",
      advanceOn: { type: "value", valid: "filled" },
    },
    {
      id: "title",
      topicStep: "details",
      target: "submit.title",
      route: "/submit",
      advanceOn: { type: "value", valid: "filled" },
    },
    {
      id: "send",
      topicStep: "send",
      target: "submit.send",
      route: "/submit",
      commit: true,
      advanceOn: { type: "done", signal: "submission-sent" },
      needs: ["url", "title"],
    },
    {
      id: "status",
      topicStep: "status",
      target: "submit.sent",
      route: "/submit",
      advanceOn: { type: "manual" },
      needs: ["send"],
    },
  ],
};
