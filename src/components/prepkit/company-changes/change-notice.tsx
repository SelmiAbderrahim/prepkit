import { getTranslations } from "next-intl/server";

import { MemberMessages } from "@/components/prepkit/member/member-messages";
import type { Locale } from "@/lib/i18n/config";
import { createTRPCApi } from "@/lib/trpc/server-caller";

import { CompanyChangeHistory } from "./change-history";
import { MarkChangesSeen } from "./mark-seen";

/**
 * Prompt 67 C.7: members who do not get change email (Free, or alerts off)
 * see published changes to their saved companies on their next visit, until
 * they mark them read. Nothing renders when there is nothing new.
 */
export async function CompanyChangeNotice({
  locale,
  emailed,
}: {
  locale: Locale;
  /** The member gets each change by email; the notice would repeat it. */
  emailed: boolean;
}) {
  if (emailed) return null;
  const api = await createTRPCApi();
  const changes = await api.companyChanges.notice().catch(() => []);
  if (!changes.length) return null;
  const t = await getTranslations({
    locale,
    namespace: "prepkit.companyChanges.notice",
  });
  return (
    <section
      aria-labelledby="pk-change-notice"
      className="mb-6 space-y-3 rounded-pk-lg border border-pk-accent bg-pk-accent-soft p-4"
      data-change-notice
    >
      <h2 id="pk-change-notice" className="font-semibold">
        {t("heading", { count: changes.length })}
      </h2>
      <p className="text-sm">{t("body")}</p>
      <CompanyChangeHistory locale={locale} changes={changes} showCompany />
      <MemberMessages locale={locale} sections={["companyChanges"]}>
        <MarkChangesSeen />
      </MemberMessages>
    </section>
  );
}
