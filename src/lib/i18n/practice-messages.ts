import type { AbstractIntlMessages } from "next-intl";

import { prepkitClientMessages } from "./client-messages";

export type PracticeMessageFeatures = {
  targetedPrep: boolean;
  aiRounds: boolean;
  weaknessLoop: boolean;
};

const section = (value: unknown) =>
  (value && typeof value === "object" ? value : {}) as AbstractIntlMessages;
const pick = (value: AbstractIntlMessages, keys: string[]) =>
  Object.fromEntries(keys.map((key) => [key, value[key] ?? {}]));

/**
 * The client catalog of `/member/interviews` (prompt 70 P0-3): the shared
 * PrepKit client messages plus the practice sections, and the feature
 * sections only while their `PREPKIT_FEATURE_*` switch is on. The page and
 * `src/lib/i18n/client-message-subsets.test.tsx` both build it here, so the
 * test renders the client tree with exactly what the page sends.
 */
export function practiceClientMessages(
  messages: AbstractIntlMessages,
  features: PracticeMessageFeatures,
): AbstractIntlMessages {
  const base = prepkitClientMessages(messages);
  const prepkit = section(messages.prepkit);
  const baseUi = section(section(base.prepkit).ui);
  const ui = section(prepkit.ui);
  const registries = section(prepkit.registries);
  const questions = section(prepkit.questions);
  return {
    ...base,
    prepkit: {
      ...section(base.prepkit),
      practice: prepkit.practice ?? {},
      interview: prepkit.interview ?? {},
      companies: prepkit.companies ?? {},
      // Prompt 62 Phase 4: shared SF leaves and the picker filters.
      ui: {
        ...baseUi,
        popover: ui.popover ?? {},
        notices: ui.notices ?? {},
        aiPolicy: ui.aiPolicy ?? {},
        externalLink: ui.externalLink ?? {},
      },
      registries: {
        difficultyLevels: registries.difficultyLevels ?? {},
        topics: registries.topics ?? {},
      },
      questions: { filters: section(questions.filters) },
      ...(features.weaknessLoop
        ? {
            reportFoot: section(prepkit.reportFoot),
          }
        : {}),
      ...(features.aiRounds
        ? { rounds: pick(section(prepkit.rounds), ["entry"]) }
        : {}),
      ...(features.targetedPrep
        ? { jobs: pick(section(prepkit.jobs), ["entry", "practice"]) }
        : {}),
    },
  };
}
