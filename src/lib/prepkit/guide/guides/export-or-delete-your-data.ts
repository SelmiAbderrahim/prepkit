import type { LiveGuide } from "../types";

/** Download a copy of your data (the member's act), then see where deletion is. The guide stops before the confirm. */
export const exportOrDeleteYourData: LiveGuide = {
  id: "export-or-delete-your-data",
  keywords: ["privacy", "export", "download", "delete", "account"],
  next: "find-a-resource",
  steps: [
    {
      id: "export",
      topicStep: "export",
      target: "privacy.export",
      route: "/member/privacy",
      commit: true,
      advanceOn: { type: "done", signal: "data-exported" },
    },
    {
      id: "delete",
      topicStep: "delete",
      target: "privacy.delete",
      route: "/member/privacy",
      advanceOn: { type: "manual" },
    },
  ],
};
