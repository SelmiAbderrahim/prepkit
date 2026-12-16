import { LegalLinks } from "@/components/prepkit/legal/links";
import { getTranslations } from "next-intl/server";

import { PkThemeRadios } from "@/components/prepkit/shell/theme-toggle";
import { StatePanel } from "@/components/prepkit/state-panel";
import {
  type Locale,
  localeConfigs,
  locales,
  prefixLocale,
} from "@/lib/i18n/config";
import { notificationsSendOn } from "@/lib/prepkit/features";
import { PREPKIT_PATHS } from "@/lib/prepkit/shell";
import { createTRPCApi } from "@/lib/trpc/server-caller";

import { GrowthBoundary } from "../growth/growth-boundary";
import { GuideLauncherPreference } from "../guide/guide-launcher-preference";
import { NotificationSettings } from "./notification-settings";
import { SettingsForm } from "./settings-forms";
import { SectionError, attempt } from "./shared";

/**
 * Account settings. Email is shown, not edited: it is the magic-link
 * address. Role and plan are never editable by a member.
 */
export async function SettingsView({
  locale,
  email,
  savedNotice,
  guideUserId = null,
}: {
  locale: Locale;
  email: string;
  savedNotice: boolean;
  /** Prompt 71 P7.4: the member's id for the "Guide me" switch. */
  guideUserId?: string | null;
}) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.member.settings",
  });
  const profile = await attempt(async () =>
    (await createTRPCApi()).account.profile(),
  );
  // Prompt 67: shown only while a feature that sends email is switched on.
  const notifications = await attempt(async () => {
    const api = await createTRPCApi();
    const access = await api.members.access();
    if (!access.features.weaknessLoop && !access.features.changeAlerts)
      return null;
    return { access, values: await api.account.notifications() };
  });
  const tn = await getTranslations({
    locale,
    namespace: "prepkit.notifications.settings",
  });
  const guide = guideUserId
    ? await attempt(async () => (await createTRPCApi()).guide.preferences())
    : null;
  const tg = await getTranslations({
    locale,
    namespace: "prepkit.guide.preference",
  });
  const card =
    "flex flex-col gap-4 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm";
  // P2-9: the address is isolated left to right inside a row that follows
  // the page direction, so it aligns to the start in Arabic too.
  const accountDetails = (
    <dl className="flex flex-col gap-1">
      <dt className="text-sm font-medium text-pk-ink">{t("email")}</dt>
      <dd className="break-all text-start text-sm text-pk-ink-muted">
        <bdi dir="ltr" data-account-email>
          {email}
        </bdi>
      </dd>
      {/* Prompt 70 P2-10: how to change it, not just that it can't be. */}
      <dd className="text-xs text-pk-ink-muted" data-account-email-hint>
        {t.rich("emailHint", {
          link: (chunks) => (
            <a
              href={prefixLocale(`${PREPKIT_PATHS.member}/support/new`, locale)}
              className="font-medium text-pk-accent-text underline underline-offset-4"
            >
              {chunks}
            </a>
          ),
        })}
      </dd>
    </dl>
  );

  return (
    <div className="flex flex-col gap-6">
      {
        await LegalLinks({
          locale,
          slugs: ["account-data", "do-not-sell", "newsletter"],
        })
      }
      {savedNotice ? (
        <StatePanel kind="recovery" live title={t("preferencesSaved")} />
      ) : null}

      {profile ? (
        // The save status slot (SF.11) reads `prepkit.ui.status`.
        <GrowthBoundary locale={locale} namespaces={[]} ui={["status"]}>
          <SettingsForm
            locale={locale}
            initialName={profile.name}
            initial={profile.preferences}
            accountDetails={accountDetails}
            localeOptions={locales.map((value) => ({
              value,
              label: localeConfigs[value].name,
              dir: localeConfigs[value].dir,
            }))}
            labels={{
              save: t("save"),
              saving: t("saving"),
              saved: t("saved"),
              offline: t("offline"),
              failed: t("failed"),
              accountHeading: t("accountHeading"),
              preferencesHeading: t("preferencesHeading"),
              name: t("name"),
              nameHint: t("nameHint"),
              language: t("language"),
              languageHint: t("languageHint"),
              languageUnset: t("languageUnset"),
              emailsLegend: t("emailsLegend"),
              emailsHint: t("emailsHint"),
              newsletter: t("newsletter"),
              newsletterHint: t("newsletterHint"),
              submissionEmails: t("submissionEmails"),
              noChanges: t("noChanges"),
            }}
          />
        </GrowthBoundary>
      ) : (
        <>
          <section aria-labelledby="pk-settings-account" className={card}>
            <h2
              id="pk-settings-account"
              className="text-base font-semibold text-pk-ink"
            >
              {t("accountHeading")}
            </h2>
            {accountDetails}
          </section>
          <SectionError
            headingLevel={2}
            title={t("errorTitle")}
            body={t("errorBody")}
            retryLabel={t("retry")}
            retryHref={prefixLocale(`${PREPKIT_PATHS.member}/settings`, locale)}
          />
        </>
      )}

      {notifications ? (
        <section aria-labelledby="pk-settings-notifications" className={card}>
          <div className="space-y-1">
            <h2
              id="pk-settings-notifications"
              className="text-base font-semibold text-pk-ink"
            >
              {tn("title")}
            </h2>
            <p className="text-sm text-pk-ink-muted">{tn("intro")}</p>
          </div>
          <GrowthBoundary
            locale={locale}
            namespaces={[]}
            extra={["notifications"]}
            ui={["status"]}
          >
            <NotificationSettings
              initial={notifications.values}
              features={notifications.access.features}
              emails={notificationsSendOn()}
            />
          </GrowthBoundary>
        </section>
      ) : null}

      {guideUserId ? (
        <section aria-labelledby="pk-settings-guide" className={card}>
          <h2
            id="pk-settings-guide"
            className="text-base font-semibold text-pk-ink"
          >
            {tg("title")}
          </h2>
          <GuideLauncherPreference
            userId={guideUserId}
            initial={guide?.guideLauncher ?? true}
            labels={{
              label: tg("label"),
              hint: tg("hint"),
              saving: tg("saving"),
              failed: tg("failed"),
            }}
          />
        </section>
      ) : null}

      <section aria-labelledby="pk-settings-theme" className={card}>
        <h2
          id="pk-settings-theme"
          className="text-base font-semibold text-pk-ink"
        >
          {t("theme")}
        </h2>
        {/* P1-2: Light, Dark or System, the same choice as the header. */}
        <PkThemeRadios legend={t("themeHint")} />
      </section>
    </div>
  );
}
