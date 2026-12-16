import type { AbstractIntlMessages } from "next-intl";

import { prepkitClientMessages } from "./client-messages";

const section = (value: unknown) =>
  (value && typeof value === "object" ? value : {}) as AbstractIntlMessages;

/**
 * The client catalog `MemberMessages` sends (prompt 67 member leaves): the
 * shared PrepKit client messages, the practice and key-entry sections every
 * model call needs, and the named `prepkit.*` sections. Pure, so the
 * message-subset test (prompt 70 P0-3) checks exactly what a page sends.
 */
export function memberClientMessages(
  messages: AbstractIntlMessages,
  sections: readonly string[],
): AbstractIntlMessages {
  const base = prepkitClientMessages(messages);
  const prepkit = section(messages.prepkit);
  const basePrepkit = section(base.prepkit);
  const ui = section(prepkit.ui);
  return {
    ...base,
    prepkit: {
      ...basePrepkit,
      ...Object.fromEntries(
        ["practice", "interview", ...sections].map((name) => [
          name,
          prepkit[name] ?? {},
        ]),
      ),
      ui: {
        ...section(basePrepkit.ui),
        popover: ui.popover ?? {},
        aiPolicy: ui.aiPolicy ?? {},
        status: ui.status ?? {},
        externalLink: ui.externalLink ?? {},
      },
    },
  };
}
