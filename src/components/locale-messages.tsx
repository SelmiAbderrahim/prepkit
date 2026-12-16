import type { AbstractIntlMessages } from "next-intl";
import { getNow, getTimeZone } from "next-intl/server";
import type { ReactNode } from "react";

import { strictMessagesEnabled } from "@/lib/i18n/message-errors";
import { ClientMessages } from "./providers";

/** Preserve next-intl's request defaults across the dedicated client boundary. */
export async function LocaleMessages({
  locale,
  messages,
  children,
}: {
  locale: string;
  messages: AbstractIntlMessages;
  children: ReactNode;
}) {
  const [now, timeZone] = await Promise.all([getNow(), getTimeZone()]);
  return (
    <ClientMessages
      locale={locale}
      messages={messages}
      now={now}
      timeZone={timeZone}
      strict={strictMessagesEnabled()}
    >
      {children}
    </ClientMessages>
  );
}
