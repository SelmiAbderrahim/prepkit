import { ChevronDown, ExternalLink } from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import {
  SLIM_FOOTER_POLICIES,
  legalPath,
  legalSlugs,
} from "@/lib/prepkit/legal";

import { AGPL_LICENSE_URL } from "./public-footer";
import { SourceRepositoryLink } from "./source-link";

export { SLIM_FOOTER_POLICIES };

/** Prompt 70 P1-2: `.pk-bar-link` in globals.css (44px target). */
const linkClass = "pk-bar-link";

/**
 * Prompt 61 P4.5: one line for member pages and 404s. It keeps the required
 * legal links (four shown, every other policy behind "More") and the AGPL
 * license and source offer; public marketing pages keep the full footer.
 * Prompt 62 P1-2: language and theme live in the header (and Settings), so
 * this footer no longer repeats them.
 */
export async function SlimFooter({
  locale,
  more = true,
}: {
  locale: Locale;
  /**
   * Prompt 70 P1-2: the "More" list of every policy. A 404 boundary sits in
   * every page's RSC payload, so it leaves the list out; "All policies"
   * still reaches each one.
   */
  more?: boolean;
}) {
  const [t, legal] = await Promise.all([
    getTranslations({ locale, namespace: "prepkit" }),
    getTranslations({ locale, namespace: "prepkit.legal" }),
  ]);
  return (
    <footer
      className="mt-auto border-t border-pk-line bg-pk-surface"
      data-pk-slim-footer
    >
      <div className="mx-auto flex max-w-pk-wide flex-col gap-x-4 px-4 py-1 text-xs text-pk-ink-muted sm:flex-row sm:flex-wrap sm:items-center sm:px-6">
        <nav aria-label={legal("ui.legal")}>
          <ul className="flex flex-wrap items-center gap-x-3">
            <li>
              {t("shell.footer.copyright", {
                // A string, so ICU does not group the digits ("2,026").
                year: String(new Date().getUTCFullYear()),
              })}
            </li>
            {SLIM_FOOTER_POLICIES.map((slug) => (
              <li key={slug}>
                <Link
                  prefetch={false}
                  href={prefixLocale(legalPath(slug), locale)}
                  className={linkClass}
                >
                  {legal(`pages.${slug}.title`)}
                </Link>
              </li>
            ))}
            <li>
              <Link
                prefetch={false}
                href={prefixLocale("/legal", locale)}
                className={linkClass}
              >
                {legal("ui.allPolicies")}
              </Link>
            </li>
            {more ? (
              <li>
                <details className="group/more">
                  <summary
                    className={`${linkClass} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}
                  >
                    {t("shell.member.more")}
                    <ChevronDown
                      aria-hidden
                      className="size-3.5 transition-transform group-open/more:rotate-180 motion-reduce:transition-none"
                    />
                  </summary>
                  <ul className="flex flex-col border-s border-pk-line ps-3">
                    {legalSlugs
                      .filter(
                        (slug) =>
                          !(SLIM_FOOTER_POLICIES as readonly string[]).includes(
                            slug,
                          ),
                      )
                      .map((slug) => (
                        <li key={slug}>
                          <Link
                            prefetch={false}
                            href={prefixLocale(legalPath(slug), locale)}
                            className={linkClass}
                          >
                            {legal(`pages.${slug}.title`)}
                          </Link>
                        </li>
                      ))}
                  </ul>
                </details>
              </li>
            ) : null}
            <li>
              <a
                href={AGPL_LICENSE_URL}
                rel="license noopener noreferrer"
                target="_blank"
                className={linkClass}
              >
                {t("shell.footer.agplLicense")}
                <ExternalLink aria-hidden className="size-3" />
              </a>
            </li>
          </ul>
        </nav>
        <div className="flex flex-wrap items-center gap-1 sm:ms-auto">
          {await SourceRepositoryLink({ locale, className: "text-xs" })}
        </div>
      </div>
    </footer>
  );
}
