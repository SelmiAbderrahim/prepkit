import { LegalLinks } from "@/components/prepkit/legal/links";
import { getTranslations } from "next-intl/server";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { guideTarget } from "@/lib/prepkit/guide/entry";
import { PREPKIT_PATHS } from "@/lib/prepkit/shell";

import { DeleteAccountDialog, ExportDataButton } from "./privacy-actions";

/**
 * Privacy actions (prompt 37): a JSON export of the member's data and
 * account deletion. Both run on the server for the session member and are
 * recorded in the account audit log. Retention is explained in plain words.
 */
export async function PrivacyView({
  locale,
  email,
}: {
  locale: Locale;
  email: string;
}) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.member.privacy",
  });
  const card =
    "flex flex-col gap-4 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm";
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="flex flex-col gap-6">
      {
        await LegalLinks({
          locale,
          slugs: ["privacy", "account-data", "do-not-sell", "cookies"],
        })
      }
      <section aria-labelledby="pk-privacy-export" className={card}>
        <h2
          id="pk-privacy-export"
          className="text-base font-semibold text-pk-ink"
        >
          {t("exportHeading")}
        </h2>
        <p className="text-sm text-pk-ink-muted">{t("exportBody")}</p>
        <ExportDataButton
          fileName={`prepkit-account-${today}.json`}
          labels={{
            action: t("exportAction"),
            pending: t("exportPending"),
            done: t("exportDone"),
            offline: t("offline"),
            failed: t("failed"),
          }}
        />
      </section>

      <section aria-labelledby="pk-privacy-retention" className={card}>
        <h2
          id="pk-privacy-retention"
          className="text-base font-semibold text-pk-ink"
        >
          {t("retentionHeading")}
        </h2>
        <ul className="flex list-disc flex-col gap-2 ps-5 text-sm text-pk-ink-muted">
          <li>{t("retention.removed")}</li>
          <li>{t("retention.submissions")}</li>
          <li>{t("retention.audit")}</li>
          <li>{t("retention.key")}</li>
        </ul>
      </section>

      <section
        aria-labelledby="pk-privacy-delete"
        {...guideTarget("privacy.delete")}
        className="flex flex-col gap-4 rounded-pk-lg border border-pk-danger/40 bg-pk-surface p-5"
      >
        <h2
          id="pk-privacy-delete"
          className="text-base font-semibold text-pk-ink"
        >
          {t("deleteHeading")}
        </h2>
        <p className="text-sm text-pk-ink-muted">{t("deleteBody")}</p>
        <div>
          <DeleteAccountDialog
            email={email}
            afterDeleteHref={prefixLocale(PREPKIT_PATHS.search, locale)}
            labels={{
              trigger: t("deleteAction"),
              title: t("deleteDialogTitle"),
              body: t("deleteDialogBody"),
              confirmField: t("deleteConfirmField"),
              confirmHint: t("deleteConfirmHint"),
              mismatch: t("deleteMismatch"),
              confirm: t("deleteConfirm"),
              pending: t("deletePending"),
              cancel: t("cancel"),
              offline: t("offline"),
              failed: t("failed"),
            }}
          />
        </div>
      </section>
    </div>
  );
}
