import { getMessages } from "next-intl/server";
import type { ReactNode } from "react";

import { LocaleMessages } from "@/components/locale-messages";
import { QueryProviders } from "@/components/query-providers";
import type { Locale } from "@/lib/i18n/config";
import {
  type DetailClientSection,
  detailClientMessages,
} from "@/lib/i18n/detail-messages";

/**
 * Client context for the member leaves on a detail page: the shared PrepKit
 * client catalog plus the client sections of `prepkit.detail`
 * (`detailClientMessages`), and one tRPC query client. Server
 * children pass through unchanged, so page copy, JSON-LD, and attribution
 * stay server-rendered.
 */
export async function MemberActionsBoundary({
  locale,
  children,
  sections,
  actionGroups,
}: {
  locale: Locale;
  children: ReactNode;
  /** `prepkit.detail` sections the leaves read; all three by default. */
  sections?: readonly DetailClientSection[];
  /** Only these `prepkit.detail.actions` groups (`detailClientMessages`). */
  actionGroups?: readonly string[];
}) {
  const messages = await getMessages({ locale });
  return (
    <LocaleMessages
      locale={locale}
      messages={detailClientMessages(messages, sections, actionGroups)}
    >
      <QueryProviders>{children}</QueryProviders>
    </LocaleMessages>
  );
}
