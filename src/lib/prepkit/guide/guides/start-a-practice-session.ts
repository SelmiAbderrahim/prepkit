import type { LiveGuide } from "../types";

/**
 * Set up a text practice session. The guide stops at the key step: it rings the key area and waits for the member,
 * and it never focuses, reads, fills or presses anything inside it (`data-guide-hands-off`). The last step ends only
 * on `guideDid("practice-started")`, raised after the server created the session.
 */
export const startAPracticeSession: LiveGuide = {
  id: "start-a-practice-session",
  keywords: ["practice", "interview", "mock", "openrouter"],
  next: "add-a-job",
  steps: [
    {
      id: "question",
      topicStep: "question",
      target: "practice.question",
      route: "/member/interviews",
      advanceOn: { type: "appear", target: "practice.settings" },
    },
    {
      id: "settings",
      topicStep: "settings",
      target: "practice.settings",
      route: "/member/interviews",
      advanceOn: { type: "appear", target: "practice.model" },
    },
    {
      id: "model",
      topicStep: "model",
      target: "practice.model",
      route: "/member/interviews",
      advanceOn: { type: "manual" },
    },
    {
      id: "key",
      topicStep: "key",
      target: "practice.key",
      route: "/member/interviews",
      advanceOn: { type: "appear", target: "practice.review" },
    },
    {
      id: "start",
      topicStep: "start",
      target: "practice.review",
      route: "/member/interviews",
      commit: true,
      advanceOn: { type: "done", signal: "practice-started" },
      needs: ["key"],
    },
  ],
};
