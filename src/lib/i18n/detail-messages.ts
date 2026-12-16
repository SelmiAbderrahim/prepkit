import type { AbstractIntlMessages } from "next-intl";

import { prepkitClientMessages } from "./client-messages";

const section = (value: unknown) =>
  (value && typeof value === "object" ? value : {}) as AbstractIntlMessages;

/** The `prepkit.detail` sections client leaves read (prompt 70 P1-2). */
export const DETAIL_CLIENT_SECTIONS = [
  "actions",
  "progress",
  "timeline",
] as const;
export type DetailClientSection = (typeof DETAIL_CLIENT_SECTIONS)[number];

/**
 * The catalog `MemberActionsBoundary` sends: the shared PrepKit client
 * messages, `prepkit.ui.status` (PkStatusSlot), and only the named
 * `prepkit.detail` sections. Question, editorial and fact copy stays on the
 * server.
 */
export function detailClientMessages(
  messages: AbstractIntlMessages,
  sections: readonly DetailClientSection[] = DETAIL_CLIENT_SECTIONS,
  /**
   * Prompt 70 P1-1: only these groups of `prepkit.detail.actions` (a
   * results page's save toggles need `favorite` and `states`).
   */
  actionGroups?: readonly string[],
): AbstractIntlMessages {
  const base = prepkitClientMessages(messages);
  const prepkit = section(messages.prepkit);
  const detail = section(prepkit.detail);
  const basePrepkit = section(base.prepkit);
  return {
    ...base,
    prepkit: {
      ...basePrepkit,
      detail: Object.fromEntries(
        sections.map((name) => [
          name,
          name === "actions" && actionGroups
            ? Object.fromEntries(
                actionGroups.map((group) => [
                  group,
                  section(detail.actions)[group] ?? {},
                ]),
              )
            : (detail[name] ?? {}),
        ]),
      ),
      ui: {
        ...section(basePrepkit.ui),
        status: section(section(prepkit.ui).status),
        // Prompt 70 P2-8: the report form's live character counter.
        form: section(section(prepkit.ui).form),
      },
    },
  };
}
