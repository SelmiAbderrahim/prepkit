import { getTranslations } from "next-intl/server";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { PREPKIT_PATHS } from "@/lib/prepkit/navigation";

import { pkButtonVariants } from "../button";
import { LegalLinks } from "../legal/links";
import { SearchBar } from "../search-bar";

/**
 * Shared 404 body for unmatched URLs and locale-level `notFound()` calls:
 * one heading, a search form, two ways forward and the legal placement
 * matrix's 404 row (Contact, Privacy, Terms). P2-25: exactly one primary
 * and one secondary action. A signed-in member goes to their account; a
 * visitor goes home (the header already offers sign-in). Both can browse
 * the directory. The surrounding shell supplies header, footer and theme.
 */
export async function NotFoundPanel({
  locale,
  signedIn = false,
}: {
  locale: Locale;
  signedIn?: boolean;
}) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.shell.notFound",
  });
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-6 px-4 py-16 text-center outline-none sm:py-24"
    >
      <p className="font-pk-mono text-sm font-medium text-pk-accent-text">
        {t("eyebrow")}
      </p>
      <h1 className="text-balance text-2xl font-semibold tracking-tight text-pk-ink">
        {t("title")}
      </h1>
      <p className="max-w-md text-pretty text-pk-ink-muted">{t("body")}</p>
      {await SearchBar({ locale, id: "not-found-search" })}
      <ul className="flex flex-wrap items-center justify-center gap-3">
        <li>
          <a
            href={prefixLocale(signedIn ? PREPKIT_PATHS.member : "/", locale)}
            className={pkButtonVariants({ variant: "primary" })}
            data-not-found-cta="primary"
          >
            {signedIn ? t("account") : t("home")}
          </a>
        </li>
        <li>
          <a
            href={prefixLocale("/browse", locale)}
            className={pkButtonVariants({ variant: "secondary" })}
            data-not-found-cta="secondary"
          >
            {t("browse")}
          </a>
        </li>
      </ul>
      <div className="text-pk-ink-muted">
        {await LegalLinks({ locale, slugs: ["contact", "privacy", "terms"] })}
      </div>
    </main>
  );
}
