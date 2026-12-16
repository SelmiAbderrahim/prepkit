import {
  ArrowUpRight,
  Bookmark,
  Home,
  LayoutList,
  LifeBuoy,
  LogOut,
  Map as MapIcon,
  MessagesSquare,
  MoreHorizontal,
  Settings,
  Shield,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import type * as React from "react";
import { Suspense } from "react";
import { SlimFooter } from "./slim-footer";

import { type Locale, localeConfigs, prefixLocale } from "@/lib/i18n/config";
import {
  MEMBER_NAV,
  type MemberNavId,
  PREPKIT_PATHS,
} from "@/lib/prepkit/shell";

import { InstantSearch } from "../instant-search";
import { RouteProgress } from "../route-progress";
import { SearchBar } from "../search-bar";
import { BrandLink } from "./brand";
import { LocaleCookieSync, PkLocaleMenu, PkNavLink } from "./client-leaves";
import { CommandPalette } from "./command-palette";
import { MemberSidebar, SidebarTip } from "./member-sidebar";
import { MobileMenu } from "./mobile-menu";
import { SessionWatcher } from "./session-watcher";
import { SkipToContent } from "./skip-to-content";
import { PkThemeToggle } from "./theme-toggle";

const ICONS: Record<MemberNavId, React.ReactNode> = {
  dashboard: <Home />,
  saved: <Bookmark />,
  progress: <LayoutList />,
  roadmaps: <MapIcon />,
  interviews: <MessagesSquare />,
  settings: <Settings />,
  privacy: <Shield />,
  support: <LifeBuoy />,
};

// In the collapsed 72px rail each link becomes a 44px square around its
// icon; px-3 keeps the icon in the same spot in both widths.
const sideLinkClass =
  "flex min-h-11 items-center gap-3 rounded-pk px-3 text-sm text-pk-ink-muted transition-colors duration-150 ease-out hover:bg-pk-sunken hover:text-pk-ink motion-reduce:transition-none [&_svg]:size-5 [&_svg]:shrink-0 group-data-[collapsed=true]/sidebar:size-11 group-data-[collapsed=true]/sidebar:justify-center group-data-[collapsed=true]/sidebar:px-0";
// Labels stay readable to screen readers when collapsed and fade back in.
const sideLabelClass =
  "min-w-0 hyphens-auto [overflow-wrap:break-word] transition-opacity duration-200 ease-out motion-reduce:transition-none group-data-[collapsed=true]/sidebar:sr-only group-data-[collapsed=true]/sidebar:opacity-0";
const sideActiveClass =
  "bg-pk-accent-soft font-semibold text-pk-accent-text hover:bg-pk-accent-soft hover:text-pk-accent-text";

/**
 * Authenticated member shell. Access is validated by the layout before this
 * renders. Desktop gets a sidebar; phones get a bottom tab bar with the four
 * most used destinations inside thumb reach and a "More" drawer for the rest.
 */
export async function MemberShell({
  locale,
  email,
  preferredLocale = null,
  sidebarCollapsed = false,
  paletteExtra = null,
  children,
}: {
  locale: Locale;
  email: string;
  /** Profile locale (P1-1), copied into this device's language cookie. */
  preferredLocale?: Locale | null;
  /** From the sidebar cookie, so the first paint has the right width. */
  sidebarCollapsed?: boolean;
  /** Prompt 71 P7.4: extra rows under the palette's search (the "Guides" group). */
  paletteExtra?: React.ReactNode;
  children: React.ReactNode;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.shell" });
  const items = MEMBER_NAV.map((item) => ({
    ...item,
    href: prefixLocale(item.path, locale),
    label: t(`member.${item.id}`),
    icon: ICONS[item.id],
  }));
  const signOutHref = prefixLocale(PREPKIT_PATHS.signOut, locale);

  const extraLinks = (
    <li>
      <SidebarTip label={t("member.signOut")}>
        <a href={signOutHref} className={sideLinkClass}>
          <LogOut aria-hidden className="rtl:-scale-x-100" />
          <span className={sideLabelClass}>{t("member.signOut")}</span>
        </a>
      </SidebarTip>
    </li>
  );

  // Prompt 70 P2-9: Roadmaps opens the public directory, so it sits in its
  // own labelled group with an icon that says the link leaves the member area.
  const memberItems = items.filter((item) => item.id !== "roadmaps");
  const directoryItems = items.filter((item) => item.id === "roadmaps");
  const fullList = (
    <ul className="flex flex-col gap-1 group-data-[collapsed=true]/sidebar:items-center">
      {memberItems.map((item) => (
        <li key={item.id}>
          <SidebarTip label={item.label}>
            <PkNavLink
              href={item.href}
              exact={item.id === "dashboard"}
              className={sideLinkClass}
              activeClassName={sideActiveClass}
            >
              <span aria-hidden>{item.icon}</span>
              <span className={sideLabelClass}>{item.label}</span>
            </PkNavLink>
          </SidebarTip>
        </li>
      ))}
      <li
        className="mt-3 self-stretch border-t border-pk-line pt-3"
        data-pk-member-directory
      >
        <p
          id="pk-member-directory-group"
          className="px-3 pb-1 text-xs font-medium text-pk-ink-muted group-data-[collapsed=true]/sidebar:sr-only"
        >
          {t("member.publicGroup")}
        </p>
        <ul
          aria-labelledby="pk-member-directory-group"
          className="flex flex-col gap-1 group-data-[collapsed=true]/sidebar:items-center"
        >
          {directoryItems.map((item) => (
            <li key={item.id}>
              <SidebarTip label={`${item.label} (${t("member.publicGroup")})`}>
                <PkNavLink
                  href={item.href}
                  className={sideLinkClass}
                  activeClassName={sideActiveClass}
                  data-pk-leaves-member
                >
                  <span aria-hidden>{item.icon}</span>
                  <span className={sideLabelClass}>{item.label}</span>
                  <ArrowUpRight
                    aria-hidden
                    className="ms-auto size-4 rtl:-scale-x-100 group-data-[collapsed=true]/sidebar:hidden"
                  />
                </PkNavLink>
              </SidebarTip>
            </li>
          ))}
        </ul>
      </li>
      <li aria-hidden className="my-2 self-stretch border-t border-pk-line" />
      {extraLinks}
    </ul>
  );

  return (
    <div className="pk-root flex min-h-screen flex-col">
      <SkipToContent label={t("skipToContent")} />
      <RouteProgress label={t("boundary.loading")} />
      <Suspense fallback={null}>
        <SessionWatcher locale={locale} />
      </Suspense>
      <LocaleCookieSync locale={preferredLocale} />
      <div className="flex flex-1">
        <MemberSidebar
          initialCollapsed={sidebarCollapsed}
          dir={localeConfigs[locale].dir}
          collapseLabel={t("member.collapseSidebar")}
          expandLabel={t("member.expandSidebar")}
          brand={
            <BrandLink
              locale={locale}
              label={t("brandHome")}
              className="min-w-0 px-2 group-data-[collapsed=true]/sidebar:size-11 group-data-[collapsed=true]/sidebar:min-w-11 group-data-[collapsed=true]/sidebar:justify-center group-data-[collapsed=true]/sidebar:px-0 group-data-[collapsed=true]/sidebar:[&>span]:hidden"
            />
          }
        >
          <nav aria-label={t("member.navLabel")}>{fullList}</nav>
          <p className="mt-auto flex min-w-0 items-center gap-2 px-1.5 text-xs text-pk-ink-muted group-data-[collapsed=true]/sidebar:justify-center group-data-[collapsed=true]/sidebar:px-0">
            <span
              aria-hidden
              className="flex size-9 shrink-0 items-center justify-center rounded-full bg-pk-accent-soft text-sm font-semibold uppercase text-pk-accent-text"
            >
              {email.charAt(0)}
            </span>
            <span className="sr-only">{t("member.signedInAs")} </span>
            <span
              dir="ltr"
              className="min-w-0 truncate group-data-[collapsed=true]/sidebar:sr-only"
            >
              {email}
            </span>
          </p>
        </MemberSidebar>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 border-b border-pk-line bg-pk-surface/95 supports-[backdrop-filter]:bg-pk-surface/85 supports-[backdrop-filter]:backdrop-blur">
            <div className="flex h-16 items-center gap-2 px-4 sm:px-6">
              <div className="lg:hidden">
                <BrandLink locale={locale} label={t("brandHome")} />
              </div>
              {/* Prompt 61 P4.4: the same palette as the public header, shown
                  as a search field on wide screens and an icon on phones. */}
              <div className="flex min-w-0 max-md:order-last md:max-w-xl md:flex-1">
                <CommandPalette
                  label={t("nav.search")}
                  title={t("nav.search")}
                  searchHref={prefixLocale(PREPKIT_PATHS.search, locale)}
                  variant="field"
                >
                  <Suspense fallback={null}>
                    <InstantSearch prefill>
                      <SearchBar locale={locale} id="pk-member-search" />
                    </InstantSearch>
                  </Suspense>
                  {paletteExtra}
                </CommandPalette>
              </div>
              <div className="ms-auto flex items-center gap-1">
                <Suspense fallback={null}>
                  <PkLocaleMenu
                    locale={locale}
                    member
                    label={t("locale.label")}
                    currentLabel={t("locale.current")}
                    browserLabel={t("locale.browser")}
                  />
                </Suspense>
                <PkThemeToggle />
              </div>
            </div>
          </header>
          <main
            id="main-content"
            tabIndex={-1}
            className="mx-auto w-full max-w-pk-data flex-1 px-4 pb-28 pt-6 outline-none sm:px-6 sm:pt-8 lg:pb-12"
          >
            {children}
          </main>
          <div className="pb-20 lg:pb-0">{await SlimFooter({ locale })}</div>
        </div>
      </div>
      <nav
        aria-label={t("member.tabsLabel")}
        data-pk-bottom-bar="tabs"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-pk-line bg-pk-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <ul className="grid grid-cols-5">
          {items
            .filter((item) => item.primary)
            .map((item) => (
              <li key={item.id}>
                <PkNavLink
                  href={item.href}
                  exact={item.id === "dashboard"}
                  className="flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-[11px] leading-tight text-pk-ink-muted [&_svg]:size-5"
                  activeClassName="font-semibold text-pk-accent-text"
                >
                  <span aria-hidden>{item.icon}</span>
                  <span className="max-w-full text-center hyphens-auto [overflow-wrap:break-word]">
                    {item.label}
                  </span>
                </PkNavLink>
              </li>
            ))}
          <li>
            <MobileMenu
              label={t("member.more")}
              title={t("member.more")}
              description={t("member.moreDescription")}
              closeLabel={t("nav.closeMenu")}
              side="end"
              triggerClassName="flex h-auto min-h-14 w-full flex-col items-center justify-center gap-0.5 rounded-none px-1 text-[11px] font-normal leading-tight text-pk-ink-muted [&_svg]:size-5"
              triggerContent={
                <>
                  <MoreHorizontal aria-hidden />
                  <span>{t("member.more")}</span>
                </>
              }
            >
              <nav aria-label={t("member.navLabel")}>{fullList}</nav>
            </MobileMenu>
          </li>
        </ul>
      </nav>
    </div>
  );
}
