import { ExternalLink } from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { Suspense } from "react";

import { env } from "@/lib/env";
import { type Locale, prefixLocale } from "@/lib/i18n/config";
import {
  LEGAL_PAGES,
  type LegalSlug,
  legalPath,
  legalSlugs,
} from "@/lib/prepkit/legal";
import {
  PREPKIT_BRAND_NAME,
  PREPKIT_PATHS,
  categoryNav,
  registryMessageKey,
  searchHref,
} from "@/lib/prepkit/shell";

import { newsletterSignupProps } from "../growth/newsletter-section";
import { NewsletterSignup } from "../growth/newsletter-signup";
import { BrandMark } from "./brand";
import { PkLocaleMenu } from "./client-leaves";
import { FooterGroup, type FooterLinkData } from "./footer-group";
import { SourceRepositoryLink } from "./source-link";
import { PublicThemeToggle } from "./theme-toggle";

/** Official AGPL-3.0 text; the license name stays in its official form. */
export const AGPL_LICENSE_URL = "https://www.gnu.org/licenses/agpl-3.0.html";

export const FOOTER_LEGAL_PATHS = {
  terms: "/legal/terms",
  privacy: "/legal/privacy",
} as const;
export const FOOTER_NEWSLETTER_PATH = "/newsletter";
export const FOOTER_SUBMIT_PATH = "/submit";

/** Sits in the bottom bar, so the Legal column does not repeat it. */
const BOTTOM_BAR_SLUGS = ["do-not-sell"] as const satisfies LegalSlug[];

/** Policies shown in each column; the rest sit behind its "More" disclosure. */
const COMPANY_PRIMARY = [
  "about",
  "contact",
  "accessibility",
  "open-source",
] as const satisfies LegalSlug[];
const LEGAL_PRIMARY = [
  "terms",
  "privacy",
  "cookies",
  "account-data",
] as const satisfies LegalSlug[];
/** Directory categories shown before the "More" disclosure. */
const DIRECTORY_PRIMARY_COUNT = 3;

// Every footer link keeps a 44px target (the prompt 54 gate). P2-7: a long
// label wraps inside its column; navigation is never ellipsized.
// Prompt 70 P1-2: `.pk-footer-link` and `.pk-bar-link` in globals.css.
const barLinkClass = "pk-bar-link";

/**
 * The one public footer: a brand line, four link columns (Product,
 * Directory, Company, Legal) and a bottom bar. Columns show their main
 * pages and keep the rest behind a "More" disclosure, so every policy is
 * still linked exactly once. On phones each column is an accordion. The compact newsletter form shows where the page
 * asks for it.
 */
export async function PublicFooter({
  locale,
  newsletter = false,
}: {
  locale: Locale;
  newsletter?: boolean;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit" });
  const legal = await getTranslations({ locale, namespace: "prepkit.legal" });
  const supportEmail = env.PREPKIT_SUPPORT_EMAIL;
  const categories = categoryNav();
  const newsletterProps = newsletter
    ? await newsletterSignupProps({ locale, surface: "home", compact: true })
    : null;
  const more = t("shell.member.more");
  const policyLink = (slug: LegalSlug): FooterLinkData => ({
    href: prefixLocale(legalPath(slug), locale),
    label: legal(`pages.${slug}.title`),
  });
  const shown: readonly string[] = [
    ...BOTTOM_BAR_SLUGS,
    ...COMPANY_PRIMARY,
    ...LEGAL_PRIMARY,
  ];
  const rest = (...names: ("legal" | "trust" | "openSource")[]) =>
    legalSlugs.filter(
      (slug) => names.includes(LEGAL_PAGES[slug]) && !shown.includes(slug),
    );
  const productLink = (path: string, label: string): FooterLinkData => ({
    href: prefixLocale(path, locale),
    label,
  });
  const categoryLink = (
    category: (typeof categories)[number],
  ): FooterLinkData => ({
    href: searchHref(locale, { topic: category.slug }),
    label: t(`registries.${registryMessageKey(category.nameKey)}`),
    plain: true,
  });

  return (
    <footer className="mt-auto border-t border-pk-line bg-pk-surface">
      <div className="mx-auto flex max-w-pk-wide flex-col gap-3 px-4 pt-6 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-semibold text-pk-ink">
            <BrandMark className="size-5" />
            <span dir="ltr" lang="en">
              {PREPKIT_BRAND_NAME}
            </span>
          </p>
          {/* P2-7: the tagline wraps instead of ending in an ellipsis. */}
          <p className="min-w-0 flex-1 basis-64 text-pretty text-xs text-pk-ink-muted">
            {t("shell.footer.tagline")}
          </p>
        </div>

        {newsletterProps ? (
          <div id="pk-footer-newsletter">
            <NewsletterSignup {...newsletterProps} layout="inline" />
          </div>
        ) : null}

        <div
          className="grid grid-cols-1 lg:grid-cols-4 lg:gap-x-8 lg:gap-y-2"
          data-legal-footer
        >
          <FooterGroup
            id="pk-footer-product"
            title={t("shell.footer.product")}
            links={[
              productLink(
                `${PREPKIT_PATHS.member}/interviews`,
                t("shell.footer.practice"),
              ),
              productLink(PREPKIT_PATHS.faq, t("shell.footer.faq")),
              // Prompt 71 P7.5: the written help pages.
              productLink(PREPKIT_PATHS.help, t("shell.footer.help")),
              productLink(FOOTER_SUBMIT_PATH, t("shell.footer.submit")),
              productLink(FOOTER_NEWSLETTER_PATH, t("shell.footer.newsletter")),
            ]}
          />
          <FooterGroup
            id="pk-footer-directory"
            title={t("shell.footer.directory")}
            links={[
              productLink(PREPKIT_PATHS.search, t("shell.nav.allResources")),
              ...categories.slice(0, DIRECTORY_PRIMARY_COUNT).map(categoryLink),
            ]}
            more={{
              label: more,
              links: [
                ...categories.slice(DIRECTORY_PRIMARY_COUNT).map(categoryLink),
                productLink("/sitemap", t("seo.title")),
              ],
            }}
          />
          <FooterGroup
            id="pk-footer-company"
            title={t("shell.footer.company")}
            links={COMPANY_PRIMARY.map(policyLink)}
            more={{
              label: more,
              links: [
                ...rest("openSource", "trust").map(policyLink),
                ...(supportEmail
                  ? [
                      {
                        href: `mailto:${supportEmail}`,
                        label: t("shell.footer.contactSupport"),
                        plain: true as const,
                      },
                    ]
                  : []),
              ],
            }}
          />
          <FooterGroup
            id="pk-footer-legal"
            title={legal("ui.legal")}
            links={LEGAL_PRIMARY.map(policyLink)}
            more={{
              label: more,
              links: [
                ...rest("legal").map(policyLink),
                productLink("/legal", legal("ui.allPolicies")),
              ],
            }}
          />
        </div>

        <div className="flex flex-col gap-x-4 border-t border-pk-line py-1 text-xs text-pk-ink-muted sm:flex-row sm:flex-wrap sm:items-center">
          <p className="flex flex-wrap items-center gap-x-3">
            <span>
              {t("shell.footer.copyright", {
                // A string, so ICU does not group the digits ("2,026").
                year: String(new Date().getUTCFullYear()),
              })}
            </span>
            <a
              href={AGPL_LICENSE_URL}
              rel="license noopener noreferrer"
              target="_blank"
              className={barLinkClass}
            >
              {t("shell.footer.agplLicense")}
              <ExternalLink aria-hidden className="size-3" />
            </a>
            {BOTTOM_BAR_SLUGS.map((slug) => (
              <Link
                key={slug}
                prefetch={false}
                href={prefixLocale(legalPath(slug), locale)}
                className={barLinkClass}
              >
                {legal(`pages.${slug}.title`)}
              </Link>
            ))}
          </p>
          <div className="flex flex-wrap items-center gap-1 sm:ms-auto">
            {await SourceRepositoryLink({ locale, className: "text-xs" })}
            <Suspense>
              <PkLocaleMenu
                locale={locale}
                label={t("shell.locale.label")}
                currentLabel={t("shell.locale.current")}
                browserLabel={t("shell.locale.browser")}
              />
            </Suspense>
            <Suspense>
              <PublicThemeToggle />
            </Suspense>
          </div>
        </div>
      </div>
    </footer>
  );
}
