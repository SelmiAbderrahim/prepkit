import { KeyRound, ShieldCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { LANDING_PRACTICE_MODES } from "@/lib/prepkit/landing";
import { LANDING_CHECK_SIGNALS } from "@/lib/prepkit/landing-check";
import { legalPath } from "@/lib/prepkit/legal";
import { PREPKIT_PATHS, authFlowHref } from "@/lib/prepkit/shell";
import { practiceIntentPath } from "@/lib/prepkit/sign-in-intent";

import { AccountMessages } from "../account/account-messages";
import type { SocialSignInConfig } from "../account/social-sign-in-buttons";
import { LandingSampleReportBody } from "./sample-report";
import { LANDING_CONTAINER } from "./section";
import { LandingTabs } from "./tabs";
import { TryQuestion } from "./try-question";

/**
 * One question card with a tab per practice mode. Answering comes before
 * the account. "Check my answer" runs an instant quick check in the browser
 * that quotes the visitor's own sentences (no account, key or model call).
 * The draft stays in this browser, and the scored AI report comes after
 * sign-in through the normal practice flow, so that action says "Continue to
 * practice" (a member: "Continue practicing"). Beside the action,
 * "See a sample report" opens that mode's prewritten, labeled sample.
 * Bring-your-own-key and the practice-only rule sit under the card as two
 * small badges.
 */
export async function TryIt({
  locale,
  social,
}: {
  locale: Locale;
  /** Prompt 70 P1-2: unused; the session decides after hydration. */
  signedIn?: unknown;
  social?: SocialSignInConfig | null;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.landing" });
  const gate = await getTranslations({
    locale,
    namespace: "prepkit.landing.gate",
  });
  const i = await getTranslations({ locale, namespace: "prepkit.interview" });
  const c = await getTranslations({
    locale,
    namespace: "prepkit.landing.check",
  });
  const total = 4;
  const checkCopy = {
    title: c("title"),
    tag: c("tag"),
    caption: c("caption"),
    summary: Array.from({ length: total + 1 }, (_, found) =>
      c("summary", { found, total }),
    ),
    found: c("found"),
    missing: c("missing"),
    notChecked: c("notChecked"),
    submit: c("submit"),
    again: c("again"),
    next: c("next"),
    nextMember: c("nextMember"),
  };

  const reports = await Promise.all(
    LANDING_PRACTICE_MODES.map((mode) =>
      LandingSampleReportBody({ locale, mode }),
    ),
  );
  const panels = LANDING_PRACTICE_MODES.map((mode, index) => {
    const practicePath = prefixLocale(
      practiceIntentPath(mode, { draft: true }),
      locale,
    );
    const question = t(`samples.${mode}.question`);
    return (
      <div key={mode}>
        <p className="text-pk-lead text-pk-ink" data-try-question>
          {question}
        </p>
        <div className="mt-5">
          <TryQuestion
            locale={locale}
            mode={mode}
            question={question}
            practicePath={practicePath}
            signInHref={authFlowHref(
              locale,
              PREPKIT_PATHS.signIn,
              practicePath,
            )}
            labels={{
              label: t("practice.try.label"),
              placeholder: t("practice.try.placeholder"),
              // P1-3: the action continues to practice (through sign-in for
              // a visitor); it does not produce a report on this page.
              submit: t("practice.try.submit"),
              submitMember: t("practice.try.submitMember"),
              required: t("practice.try.required"),
              saveFailed: t("practice.try.saveFailed"),
              secret: t("practice.try.secret"),
              continue: t("practice.try.continue"),
              note: t("practice.try.note"),
            }}
            check={{
              ...checkCopy,
              signal: Object.fromEntries(
                LANDING_CHECK_SIGNALS[mode].map((signal) => [
                  signal,
                  {
                    label: c(`signals.${signal}.label`),
                    tip: c(`signals.${signal}.tip`),
                  },
                ]),
              ),
            }}
            sample={{
              open: t("sampleReport.open"),
              tag: t("demo.label"),
              report: reports[index],
            }}
            dialog={{
              title: gate("report.title"),
              body: gate("report.body"),
              close: gate("close"),
              fullPage: gate("fullPage"),
            }}
            social={social}
          />
        </div>
      </div>
    );
  });

  return (
    <section
      id="pk-landing-try"
      aria-labelledby="pk-landing-try-heading"
      className="pk-section bg-gradient-to-b from-transparent via-pk-surface/40 to-transparent"
    >
      <div className={LANDING_CONTAINER}>
        <h2
          id="pk-landing-try-heading"
          className="pk-display text-center text-pk-h2-sm text-pk-ink lg:text-pk-h2"
        >
          {t("practice.title")}
        </h2>
        <div className="pk-frame mx-auto mt-10 max-w-3xl rounded-pk-xl bg-pk-surface p-5 shadow-pk-lg sm:p-8">
          {/* The sign-in dialog's form reads `prepkit.account`
              (prompt 70 P1-2: not in the root client catalog). */}
          <AccountMessages>
            <LandingTabs
              label={t("practice.modesLabel")}
              listClassName="w-full sm:w-auto"
              tabs={LANDING_PRACTICE_MODES.map((mode) => ({
                id: mode,
                label: i(`modes.${mode}`),
              }))}
              panels={panels}
            />
          </AccountMessages>
        </div>
        <ul className="mx-auto mt-5 flex max-w-3xl flex-wrap items-center justify-center gap-2 text-pk-xs text-pk-ink-muted">
          <li data-legal-placement="practice">
            <Link
              prefetch={false}
              href={prefixLocale(legalPath("byok"), locale)}
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-pk-line px-3.5 transition-colors hover:border-pk-line-strong hover:text-pk-ink"
            >
              <KeyRound aria-hidden className="size-3.5 text-pk-accent-text" />
              {t("practice.key.title")}
            </Link>
          </li>
          <li className="inline-flex min-h-11 items-center gap-2 rounded-full border border-pk-line px-3.5">
            <ShieldCheck aria-hidden className="size-3.5 text-pk-accent-text" />
            {t("practice.integrity")}
          </li>
        </ul>
      </div>
    </section>
  );
}
