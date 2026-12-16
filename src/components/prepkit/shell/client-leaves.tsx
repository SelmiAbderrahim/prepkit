"use client";

import { Check, Globe, LogIn } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import * as React from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  type Locale,
  localeConfigs,
  locales,
  stripLocale,
} from "@/lib/i18n/config";
import {
  readLocaleCookie,
  writeLocaleCookie,
} from "@/lib/i18n/locale-preference";
import { memberApi, memberRequestId } from "@/lib/prepkit/member-client";
import {
  PREPKIT_PATHS,
  authFlowHref,
  localizedHref,
  safeReturnPath,
} from "@/lib/prepkit/navigation";
import { cn } from "@/lib/utils";

import { pkButtonVariants } from "../button";
import { useMemberMode } from "../detail/use-member";
import { ClientButton, useHydrated } from "../hydration";
import { useHeroCtaVisibility } from "../landing/use-hero-cta";

function useCurrentLocation(): { pathname: string; search: string } {
  const pathname = usePathname() ?? "/";
  const params = useSearchParams();
  const query = params?.toString() ?? "";
  return { pathname, search: query ? `?${query}` : "" };
}

/** Labels for the language choices (header menu and mobile drawer). */
export type LocaleChoiceLabels = {
  /** Names the menu trigger or the drawer group. */
  label: string;
  /** Spoken after the active entry, e.g. "(current language)". */
  currentLabel: string;
  /** "No preference: use browser language". */
  browserLabel: string;
};

/** A signed-in switch waits this long for the profile save, then navigates. */
const PROFILE_SAVE_TIMEOUT_MS = 4000;

/**
 * Prompt 62 P1-1: one way to change language for the header menu, the
 * mobile drawer and (by the same cookie) Settings. A choice is stored in
 * the `NEXT_LOCALE` cookie; for a signed-in member it also becomes the
 * profile locale through `account.updateLocale`, which keeps every other
 * preference and is safe to repeat. `null` clears both, and the bare URL
 * then follows the browser language. A failed profile save never blocks
 * the switch. Full navigations, so the root layout re-renders `lang`/`dir`.
 */
export function useLocaleSwitch(member?: boolean) {
  const { pathname, search } = useCurrentLocation();
  // Prompt 70 P1-2: public pages render the same HTML for every visitor, so
  // a menu there does not know the viewer; the session tells it after
  // hydration. The member shell still passes `member` explicitly.
  const mode = useMemberMode();
  const isMember = member ?? mode === "member";
  const hrefFor = (target: Locale | null) =>
    target
      ? localizedHref(pathname, search, target)
      : `${stripLocale(pathname) || "/"}${search}`;
  const choose = async (target: Locale | null) => {
    writeLocaleCookie(target);
    if (isMember) {
      await Promise.race([
        memberApi()
          .account.updateLocale.mutate({
            locale: target,
            requestId: memberRequestId(),
          })
          .catch(() => null),
        new Promise((resolve) => setTimeout(resolve, PROFILE_SAVE_TIMEOUT_MS)),
      ]);
    }
    window.location.assign(hrefFor(target));
  };
  /** Plain clicks switch here; modified clicks keep the browser default. */
  const onClick =
    (target: Locale | null) => (event: React.MouseEvent<HTMLAnchorElement>) => {
      if (
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      event.preventDefault();
      void choose(target);
    };
  return { hrefFor, choose, onClick };
}

/** True when this browser has no stored language choice. */
function useNoStoredChoice(): boolean {
  const hydrated = useHydrated();
  return hydrated && readLocaleCookie(document.cookie) === null;
}

const choiceRowClass =
  "flex min-h-11 w-full items-center gap-2 rounded-pk px-3 text-sm text-pk-ink hover:bg-pk-sunken focus:bg-pk-sunken data-[highlighted]:bg-pk-sunken";

/**
 * Locale menu that keeps the current route and every query parameter
 * (search text and filters), plus "Use browser language".
 */
export function PkLocaleMenu({
  locale,
  label,
  currentLabel,
  browserLabel,
  member,
}: {
  locale: Locale;
  member?: boolean;
} & LocaleChoiceLabels) {
  const { hrefFor, onClick } = useLocaleSwitch(member);
  const noChoice = useNoStoredChoice();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <ClientButton
          className={cn(
            pkButtonVariants({ variant: "ghost" }),
            "gap-1.5 px-2.5",
          )}
        >
          <Globe aria-hidden className="size-5" />
          <span className="sr-only">{label}</span>
          <span
            lang={localeConfigs[locale].tag}
            dir={localeConfigs[locale].dir}
            className="text-sm font-medium max-sm:sr-only"
          >
            {localeConfigs[locale].name}
          </span>
        </ClientButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        data-pk-portal
        className="pk-root min-w-[11rem] border-pk-line bg-pk-surface"
      >
        {locales.map((code) => {
          const cfg = localeConfigs[code];
          const active = code === locale;
          return (
            <DropdownMenuItem key={code} asChild>
              <a
                href={hrefFor(code)}
                hrefLang={cfg.tag}
                lang={cfg.tag}
                aria-current={active ? "true" : undefined}
                onClick={onClick(code)}
                className={cn(choiceRowClass, active && "font-semibold")}
              >
                {/* Shrink-wrapped and pushed to the start edge, so an RTL
                    name lines up with the LTR names instead of hugging the
                    far edge of its own box. */}
                <span className="me-auto" dir={cfg.dir}>
                  {cfg.name}
                </span>
                {active ? (
                  <>
                    <span className="sr-only">{currentLabel}</span>
                    <Check aria-hidden className="size-4 text-pk-accent-text" />
                  </>
                ) : null}
              </a>
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator className="bg-pk-line" />
        <DropdownMenuItem asChild>
          <a
            href={hrefFor(null)}
            onClick={onClick(null)}
            data-locale-choice="browser"
            className={cn(choiceRowClass, "text-pk-ink-muted")}
          >
            <span className="me-auto">{browserLabel}</span>
            {noChoice ? (
              <Check aria-hidden className="size-4 text-pk-accent-text" />
            ) : null}
          </a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The same choices as a plain list, for the mobile drawer: one 44px row per
 * language, `aria-current` on the page's language, and "Use browser
 * language" last.
 */
export function PkLocaleList({
  locale,
  label,
  currentLabel,
  browserLabel,
  member,
}: {
  locale: Locale;
  member?: boolean;
} & LocaleChoiceLabels) {
  const { hrefFor, onClick } = useLocaleSwitch(member);
  return (
    <ul aria-label={label} className="flex flex-col gap-0.5">
      {locales.map((code) => {
        const cfg = localeConfigs[code];
        const active = code === locale;
        return (
          <li key={code}>
            <a
              href={hrefFor(code)}
              hrefLang={cfg.tag}
              lang={cfg.tag}
              aria-current={active ? "true" : undefined}
              onClick={onClick(code)}
              className={cn(
                choiceRowClass,
                active
                  ? "bg-pk-accent-soft font-semibold text-pk-accent-text"
                  : "text-pk-ink",
              )}
            >
              <span className="me-auto" dir={cfg.dir}>
                {cfg.name}
              </span>
              {active ? (
                <>
                  <span className="sr-only">{currentLabel}</span>
                  <Check aria-hidden className="size-4" />
                </>
              ) : null}
            </a>
          </li>
        );
      })}
      <li>
        <a
          href={hrefFor(null)}
          onClick={onClick(null)}
          data-locale-choice="browser"
          className={cn(choiceRowClass, "text-pk-ink-muted")}
        >
          {browserLabel}
        </a>
      </li>
    </ul>
  );
}

/**
 * Copies the profile locale into this device's cookie, so a bare URL opens
 * in the member's language here too (profile first, then cookie). A member
 * without a profile locale keeps whatever this device chose.
 */
export function LocaleCookieSync({ locale }: { locale: Locale | null }) {
  React.useEffect(() => {
    if (locale && readLocaleCookie(document.cookie) !== locale)
      writeLocaleCookie(locale);
  }, [locale]);
  return null;
}

/**
 * Sign-in entry that returns the member to exactly this page and query.
 * With `startFree`, on a page with a hero call to action, it becomes a
 * filled "Start free" once that hero has scrolled out of view, so a primary
 * action is visible at every scroll position.
 */
export function PkSignInLink({
  locale,
  label,
  className,
  startFree,
}: {
  locale: Locale;
  label: string;
  className?: string;
  startFree?: { label: string; href: string };
}) {
  const { pathname, search } = useCurrentLocation();
  const hero = useHeroCtaVisibility();
  // Already on the sign-in flow: a second "Sign in" entry is noise.
  if (stripLocale(pathname).startsWith(PREPKIT_PATHS.signIn)) return null;
  if (startFree && hero === "hidden")
    return (
      <Link
        href={startFree.href}
        prefetch={false}
        className={cn(pkButtonVariants({ variant: "primary" }), className)}
      >
        <span>{startFree.label}</span>
      </Link>
    );
  const next = safeReturnPath(`${pathname}${search}`, locale);
  return (
    <Link
      href={authFlowHref(locale, PREPKIT_PATHS.signIn, next)}
      prefetch={false}
      className={cn(pkButtonVariants({ variant: "secondary" }), className)}
    >
      <LogIn aria-hidden className="rtl:-scale-x-100" />
      {/* Icon-only below 400px so the header stays on one row. */}
      <span className="max-[399px]:sr-only">{label}</span>
    </Link>
  );
}

/**
 * Whether `href` is the current page. With `matchQuery` the link's query
 * must equal the current one (search and category links share a path).
 */
export function isCurrentHref(
  href: string,
  pathname: string,
  search: URLSearchParams | null,
  { exact = false, matchQuery = false } = {},
): boolean {
  const [path = "", query] = href.split("?");
  const pathActive = exact
    ? pathname === path
    : pathname === path || pathname.startsWith(`${path}/`);
  if (!matchQuery) return pathActive;
  if (pathname !== path) return false;
  const want = new URLSearchParams(query ?? "");
  const have = search ?? new URLSearchParams();
  const keys = new Set([...want.keys(), ...have.keys()]);
  for (const key of keys)
    if (want.getAll(key).join("\u0000") !== have.getAll(key).join("\u0000"))
      return false;
  return true;
}

/** Navigation link that marks the current page for assistive technology. */
export function PkNavLink({
  href: guestHref,
  memberHref,
  exact = false,
  matchQuery = false,
  className,
  activeClassName,
  children,
  ...rest
}: Omit<React.ComponentProps<typeof Link>, "href" | "className"> & {
  href: string;
  exact?: boolean;
  /** Search and category links: the query has to match too. */
  matchQuery?: boolean;
  className?: string;
  activeClassName?: string;
  /** Prompt 70 P1-2: the target for a signed-in member, after hydration. */
  memberHref?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const search = useSearchParams();
  const member = useMemberMode() === "member";
  const href = member && memberHref ? memberHref : guestHref;
  const active = isCurrentHref(href, pathname, search, { exact, matchQuery });
  return (
    <Link
      {...rest}
      href={href}
      prefetch={false}
      aria-current={active ? "page" : undefined}
      className={cn(className, active && activeClassName)}
    >
      {children}
    </Link>
  );
}

/**
 * Prompt 70 P1-2: per-viewer pieces of a public page are islands. The server
 * renders `fallback` (the visitor's view) for everyone, so the HTML of a
 * public page is the same for every visitor; after hydration a signed-in
 * member's session swaps in `children`.
 */
export function MemberOnly({
  children,
  fallback = null,
}: {
  children: React.ReactNode;
  fallback?: React.ReactNode;
}) {
  return useMemberMode() === "member" ? children : fallback;
}
