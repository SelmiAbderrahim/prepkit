import type { LiveGuide } from "../types";

/** Read a card, show its answer, then mark it (the member's write, proved by its success). */
export const studyWithFlashcards: LiveGuide = {
  id: "study-with-flashcards",
  keywords: ["flashcards", "cards", "review", "study"],
  next: "start-a-practice-session",
  steps: [
    {
      id: "card",
      topicStep: "card",
      target: "flashcards.card",
      route: "/questions/practice/flashcards",
      advanceOn: { type: "manual" },
    },
    {
      id: "flip",
      topicStep: "flip",
      target: "flashcards.flip",
      route: "/questions/practice/flashcards",
      advanceOn: { type: "appear", target: "flashcards.mark" },
      nextAction: "click-target",
    },
    {
      id: "mark",
      topicStep: "mark",
      target: "flashcards.mark",
      route: "/questions/practice/flashcards",
      commit: true,
      advanceOn: { type: "done", signal: "flashcard-marked" },
      needs: ["flip"],
    },
  ],
};
