import { getLocale, getMessages } from "next-intl/server";
import type { ReactNode } from "react";

import { LocaleMessages } from "@/components/locale-messages";
import { accountClientMessages } from "@/lib/i18n/client-messages";

/**
 * Prompt 70 P1-2: client copy for the account leaves inside `children`
 * (`prepkit.account`), so other pages do not carry it.
 */
export async function AccountMessages({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  const messages = await getMessages({ locale });
  return (
    <LocaleMessages locale={locale} messages={accountClientMessages(messages)}>
      {children}
    </LocaleMessages>
  );
}
