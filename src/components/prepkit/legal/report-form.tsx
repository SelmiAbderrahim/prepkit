import { LocaleMessages } from "@/components/locale-messages";
import { QueryProviders } from "@/components/query-providers";
import type { Locale } from "@/lib/i18n/config";
import { ITEM_REPORT_TARGETS } from "@/lib/prepkit/item-reports";
import { getMessages, getTranslations } from "next-intl/server";
import { z } from "zod";
import { LegalReportEntry } from "./report-entry";

export async function LegalReportForm({
  locale,
  query,
}: { locale: Locale; query: Record<string, string | string[] | undefined> }) {
  const parsed = z
    .object({
      targetType: z.enum(ITEM_REPORT_TARGETS),
      targetId: z.string().uuid(),
    })
    .safeParse(query);
  if (!parsed.success) return null;
  const messages = await getMessages({ locale });
  const t = await getTranslations({ locale, namespace: "prepkit.legal" });
  const prepkit = messages.prepkit as import("next-intl").AbstractIntlMessages;
  return await LocaleMessages({
    locale,
    messages: { prepkit: { detail: prepkit.detail ?? {} } },
    children: (
      <QueryProviders>
        <LegalReportEntry
          locale={locale}
          {...parsed.data}
          title={t("pages.takedown.title")}
        />
      </QueryProviders>
    ),
  });
}
