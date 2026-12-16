import { getMessages } from "next-intl/server";
import type { ReactNode } from "react";

import { LocaleMessages } from "@/components/locale-messages";
import { QueryProviders } from "@/components/query-providers";
import type { Locale } from "@/lib/i18n/config";
import { memberClientMessages } from "@/lib/i18n/member-messages";

/**
 * Client catalog and query runtime for prompt 67 member leaves: the shared
 * PrepKit client messages plus only the named `prepkit.*` sections, and the
 * practice and key-entry sections every model call needs.
 */
export async function MemberMessages({
  locale,
  sections,
  children,
}: {
  locale: Locale;
  sections: readonly string[];
  children: ReactNode;
}) {
  const messages = await getMessages({ locale });
  return (
    <LocaleMessages
      locale={locale}
      messages={memberClientMessages(messages, sections)}
    >
      <QueryProviders>{children}</QueryProviders>
    </LocaleMessages>
  );
}
