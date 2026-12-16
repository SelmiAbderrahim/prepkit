import { UserRound } from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { Suspense } from "react";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import {
  type DirectoryFamily,
  directoryHubPath,
} from "@/lib/prepkit/directory-pages";
import {
  PREPKIT_PATHS,
  authFlowHref,
  categoryNav,
  registryMessageKey,
  searchHref,
} from "@/lib/prepkit/shell";
import {
  type PublishedGuideHub,
  publishedGuideHubs,
} from "@/server/prepkit/landing";

import { pkButtonVariants } from "../button";
import { InstantSearch } from "../instant-search";
import { SearchBar } from "../search-bar";
import { BrandLink } from "./brand";
import {
  MemberOnly,
  PkLocaleList,
  PkLocaleMenu,
  PkNavLink,
  PkSignInLink,
} from "./client-leaves";
import { CommandPalette } from "./command-palette";
import { DirectoryMenu } from "./directory-menu";
import { MobileMenu } from "./mobile-menu";
import { PkThemeRadios, PublicThemeToggle } from "./theme-toggle";

/** Guide hubs in the header's Guides menu, in menu order. */
const GUIDE_FAMILIES: readonly DirectoryFamily[] = [
  "best",
  "topic",
  "language",
  "role",
];

async function guideHubs(): Promise<PublishedGuideHub[]> {
  try {
    return await publishedGuideHubs();
  } catch {
    return [];
  }
}

/**
 * Public shell header: identity, search first, category navigation from the
 * taxonomy registry, locale, theme, and one account entry. On narrow screens
 * the search field takes its own full-width row and categories move into the
 * menu drawer.
 * The nonce-bearing locale layout is dynamic, so the URL-aware controls can
 * render with the header instead of streaming separate placeholder swaps.
 */
export async function PublicHeader({
  locale,
  searchDefault = "",
  showSearch = true,
  showCategories = true,
}: {
  locale: Locale;
  /**
   * Prompt 70 P1-2: no viewer. The header HTML is the same for every
   * visitor; account control, the practice target and the locale menu's
   * profile save follow the session after hydration (`MemberOnly`,
   * `PkNavLink memberHref`, `useLocaleSwitch`).
   */
  viewer?: unknown;
  searchDefault?: string;
  /**
   * The landing page owns the one search box above the fold, so it hides
   * the header field; every other page keeps it, full-width on narrow
   * screens.
   */
  showSearch?: boolean;
  /** Focused task pages (sign-in) hide the desktop category row. */
  showCategories?: boolean;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit" });
  const categories = categoryNav().map((category) => ({
    ...category,
    label: t(`registries.${registryMessageKey(category.nameKey)}`),
    href: searchHref(locale, { topic: category.slug }),
  }));
  const allHref = prefixLocale(PREPKIT_PATHS.search, locale);
  // Content-depth program (2026-12-10): guide hubs that have published
  // pages. An empty hub is a noindex utility page, so it gets no header
  // link; an unavailable read hides the menu rather than guessing.
  const published = await guideHubs();
  const guideItems = GUIDE_FAMILIES.filter((family) =>
    published.some((hub) => hub.family === family),
  ).map((family) => ({
    id: `guide-${family}`,
    label: t(`directory.families.${family}`),
    href: prefixLocale(directoryHubPath(family), locale),
  }));

  const menuItems = [
    { id: "all", label: t("shell.nav.allResources"), href: allHref },
    {
      id: "roadmaps",
      label: t("shell.nav.roadmaps"),
      href: prefixLocale(PREPKIT_PATHS.roadmaps, locale),
    },
    // Prompt 61 P4.2: the public indexes beside resources and roadmaps.
    {
      id: "questions",
      label: t("shell.nav.questions"),
      href: prefixLocale(PREPKIT_PATHS.questions, locale),
    },
    // Content-depth program (2026-12-09): PrepKit original practice questions.
    {
      id: "question-practice",
      label: t("shell.nav.questionPractice"),
      href: prefixLocale(PREPKIT_PATHS.questionPractice, locale),
    },
    {
      id: "companies",
      label: t("shell.nav.companies"),
      href: prefixLocale(PREPKIT_PATHS.companies, locale),
    },
    {
      id: "company-policies",
      label: t("shell.nav.companyPolicies"),
      href: prefixLocale(PREPKIT_PATHS.companyPolicies, locale),
    },
    ...categories.map((category) => ({
      id: category.slug,
      label: category.label,
      href: category.href,
    })),
  ];
  const primaryLinks = [
    {
      id: "practice",
      label: t("shell.nav.practice"),
      // P4.1: members go straight to practice; visitors to the landing's
      // try-it section. Prompt 70 P1-2: the server renders the visitor's
      // target; a member's session switches it after hydration.
      href: `${prefixLocale("/", locale)}#pk-landing-try`,
      memberHref: prefixLocale(`${PREPKIT_PATHS.member}/interviews`, locale),
    },
    {
      id: "faq",
      label: t("shell.nav.faq"),
      href: prefixLocale(PREPKIT_PATHS.faq, locale),
    },
  ];
  // Prompt 70 P1-2: shell link classes live in globals.css.
  const navLinkClass = "pk-nav-link";
  const localeLabels = {
    label: t("shell.locale.label"),
    currentLabel: t("shell.locale.current"),
    browserLabel: t("shell.locale.browser"),
  };

  // P2-14: the drawer is the whole header on a phone, so it groups every
  // destination plus account, language and theme. Rows are 44px, the page
  // in view is `aria-current`, and muted ink keeps AA on the surface.
  const drawerLinkClass = "pk-drawer-link";
  const drawerActiveClass = "pk-drawer-link-active";
  const drawerHeadingClass = "pk-drawer-heading";
  const drawerGroup = (
    id: string,
    heading: string,
    items: { id: string; label: string; href: string; memberHref?: string }[],
    matchQuery = false,
  ) => (
    <nav aria-labelledby={id} className="flex flex-col">
      <h3 id={id} className={drawerHeadingClass}>
        {heading}
      </h3>
      <ul className="flex flex-col gap-0.5">
        {items.map((item) => (
          <li key={item.id}>
            <PkNavLink
              href={item.href}
              memberHref={item.memberHref}
              exact
              matchQuery={matchQuery || item.href.includes("?")}
              className={drawerLinkClass}
              activeClassName={drawerActiveClass}
            >
              {item.label}
            </PkNavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
  const drawer = (
    <div className="mt-4 flex flex-col gap-5">
      {drawerGroup(
        "pk-drawer-directory",
        t("shell.nav.directory"),
        menuItems,
        true,
      )}
      {guideItems.length
        ? drawerGroup("pk-drawer-guides", t("shell.nav.guides"), guideItems)
        : null}
      {drawerGroup(
        "pk-drawer-product",
        t("shell.footer.product"),
        primaryLinks,
      )}
      <section aria-labelledby="pk-drawer-account" className="flex flex-col">
        <h3 id="pk-drawer-account" className={drawerHeadingClass}>
          {t("shell.nav.account")}
        </h3>
        <MemberOnly
          fallback={
            <PkSignInLink
              locale={locale}
              label={t("shell.nav.signIn")}
              className="w-full justify-start"
            />
          }
        >
          <PkNavLink
            href={prefixLocale(PREPKIT_PATHS.member, locale)}
            className={drawerLinkClass}
            activeClassName={drawerActiveClass}
          >
            <UserRound aria-hidden className="me-2 size-4" />
            {t("shell.nav.account")}
          </PkNavLink>
        </MemberOnly>
      </section>
      <section aria-labelledby="pk-drawer-language" className="flex flex-col">
        <h3 id="pk-drawer-language" className={drawerHeadingClass}>
          {t("shell.nav.languageHeading")}
        </h3>
        <PkLocaleList locale={locale} {...localeLabels} />
      </section>
      <PkThemeRadios
        legend={t("shell.nav.themeHeading")}
        className="px-3"
        legendClassName="-mx-3 px-3 pb-1 text-pk-xs uppercase tracking-wider text-pk-ink-muted"
      />
    </div>
  );

  return (
    <header className="sticky top-0 z-30 border-b border-pk-line bg-pk-canvas/80 supports-[backdrop-filter]:backdrop-blur-md">
      <div className="mx-auto flex max-w-pk-wide items-center gap-x-2 px-4 py-2.5 sm:px-6">
        <div className="lg:hidden">
          <Suspense>
            <MobileMenu
              label={t("shell.nav.menu")}
              title={t("shell.nav.menu")}
              description={t("shell.nav.menuDescription")}
              closeLabel={t("shell.nav.closeMenu")}
            >
              {drawer}
            </MobileMenu>
          </Suspense>
        </div>
        <BrandLink locale={locale} label={t("shell.brandHome")} />
        {showCategories ? (
          <nav
            aria-label={t("shell.nav.primaryLabel")}
            className="ms-6 hidden items-center gap-1 lg:flex"
          >
            <DirectoryMenu label={t("shell.nav.directory")} items={menuItems} />
            {guideItems.length ? (
              <DirectoryMenu label={t("shell.nav.guides")} items={guideItems} />
            ) : null}
            {primaryLinks.map((item) => (
              <PkNavLink
                key={item.id}
                href={item.href}
                memberHref={"memberHref" in item ? item.memberHref : undefined}
                exact
                className={navLinkClass}
                activeClassName="font-medium text-pk-ink"
              >
                {item.label}
              </PkNavLink>
            ))}
          </nav>
        ) : null}
        <div className="ms-auto flex items-center gap-1">
          {showSearch ? (
            // Only the async field inside the dialog streams; the trigger
            // (a plain search link before hydration) renders with the header.
            <CommandPalette
              label={t("shell.nav.search")}
              title={t("shell.nav.search")}
              searchHref={`${prefixLocale(PREPKIT_PATHS.search, locale)}${
                searchDefault
                  ? `?${new URLSearchParams({ q: searchDefault })}`
                  : ""
              }`}
              className="me-1"
            >
              <Suspense>
                <InstantSearch prefill>
                  <SearchBar
                    locale={locale}
                    id="pk-header-search"
                    defaultValue={searchDefault}
                  />
                </InstantSearch>
              </Suspense>
            </CommandPalette>
          ) : null}
          <Suspense>
            <PkLocaleMenu locale={locale} {...localeLabels} />
          </Suspense>
          <Suspense>
            <PublicThemeToggle />
          </Suspense>
          <MemberOnly
            fallback={
              <Suspense>
                <PkSignInLink
                  locale={locale}
                  label={t("shell.nav.signIn")}
                  className="max-sm:px-3"
                  startFree={{
                    label: t("shell.nav.startFree"),
                    href: authFlowHref(locale, PREPKIT_PATHS.signIn, null),
                  }}
                />
              </Suspense>
            }
          >
            <Link
              href={prefixLocale(PREPKIT_PATHS.member, locale)}
              className={pkButtonVariants({ variant: "secondary" })}
            >
              <UserRound aria-hidden />
              <span className="max-sm:sr-only">{t("shell.nav.account")}</span>
            </Link>
          </MemberOnly>
        </div>
      </div>
    </header>
  );
}
