import type { AbstractIntlMessages } from "next-intl";
import { getMessages } from "next-intl/server";
import type { ReactNode } from "react";

import { LocaleMessages } from "@/components/locale-messages";
import { prepkitClientMessages } from "@/lib/i18n/client-messages";
import type { Locale } from "@/lib/i18n/config";

export type GrowthNamespace =
  | "newsletter"
  | "confirm"
  | "preferences"
  | "unsubscribe"
  | "submit"
  | "status"
  | "badge"
  | "dashboard";

/**
 * Client catalog for prompt 41 leaves: the shared PrepKit client messages
 * plus only the `prepkit.growth` sections a page needs, so the growth copy
 * never inflates unrelated pages. Server children render unchanged.
 */
export async function GrowthBoundary({
  locale,
  namespaces,
  extra = [],
  ui = [],
  children,
}: {
  locale: Locale;
  namespaces: readonly GrowthNamespace[];
  /** Other `prepkit.*` sections a leaf needs, such as `registries`. */
  extra?: readonly string[];
  /** `prepkit.ui.*` sections a shared leaf reads, such as `form`. */
  ui?: readonly string[];
  children: ReactNode;
}) {
  const messages = await getMessages({ locale });
  const base = prepkitClientMessages(messages);
  const prepkit = (messages.prepkit ?? {}) as AbstractIntlMessages;
  const growth = (prepkit.growth ?? {}) as AbstractIntlMessages;
  const picked = Object.fromEntries(
    namespaces.map((name) => [name, growth[name] ?? {}]),
  );
  const additions = Object.fromEntries(
    extra.map((name) => [name, prepkit[name] ?? {}]),
  );
  const basePrepkit = (base.prepkit ?? {}) as AbstractIntlMessages;
  const uiCatalog = (prepkit.ui ?? {}) as AbstractIntlMessages;
  const uiAdditions: AbstractIntlMessages = ui.length
    ? {
        ui: {
          ...((basePrepkit.ui ?? {}) as AbstractIntlMessages),
          ...Object.fromEntries(
            ui.map((name) => [name, uiCatalog[name] ?? {}]),
          ),
        },
      }
    : {};
  return (
    <LocaleMessages
      locale={locale}
      messages={{
        ...base,
        prepkit: {
          ...basePrepkit,
          ...additions,
          ...uiAdditions,
          growth: picked,
        },
      }}
    >
      {children}
    </LocaleMessages>
  );
}
