"use client";

import { useLocale, useTranslations } from "next-intl";

import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import {
  NOT_FOUND_LEGAL_SLUGS,
  SLIM_FOOTER_POLICIES,
  legalPath,
} from "@/lib/prepkit/legal";
import { PREPKIT_PATHS } from "@/lib/prepkit/navigation";
import { PREPKIT_BRAND_NAME } from "@/lib/prepkit/shell";

import { pkButtonVariants } from "../button";
import { StatePanel } from "../state-panel";
import { SkipToContent } from "./skip-to-content";

/**
 * Prompt 70 P1-2: the `[locale]` not-found boundary. Next.js renders a
 * layout's not-found element into the RSC payload of every page below it,
 * so this one is a prop-free client leaf: a page carries one component
 * reference instead of a full header, 404 body and footer. Its copy comes
 * from the root client catalog. PrepKit groups keep their own boundaries
 * inside their shells; this one covers the rest with one heading, a search
 * form, two ways forward and the Contact, Privacy and Terms links.
 */
export function LocaleNotFound() {
  const locale = parseLocale(useLocale());
  const t = useTranslations("prepkit.shell");
  const legal = useTranslations("prepkit.legal");
  return (
    <div className="pk-root flex min-h-screen flex-col">
      <SkipToContent label={t("skipToContent")} />
      <header className="border-b border-pk-line">
        <div className="mx-auto flex max-w-pk-wide items-center px-4 sm:px-6">
          <a
            href={prefixLocale("/", locale)}
            className="inline-flex min-h-11 items-center font-semibold text-pk-ink"
          >
            <span dir="ltr" lang="en">
              {PREPKIT_BRAND_NAME}
            </span>
          </a>
        </div>
      </header>
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-6 px-4 py-16 text-center outline-none sm:py-24"
      >
        <p className="font-pk-mono text-sm font-medium text-pk-accent-text">
          {t("notFound.eyebrow")}
        </p>
        <h1 className="text-balance text-2xl font-semibold tracking-tight text-pk-ink">
          {t("notFound.title")}
        </h1>
        <p className="max-w-md text-pretty text-pk-ink-muted">
          {t("notFound.body")}
        </p>
        <form
          role="search"
          method="get"
          action={prefixLocale(PREPKIT_PATHS.search, locale)}
          className="flex w-full max-w-md gap-2"
        >
          <label htmlFor="not-found-q" className="sr-only">
            {t("nav.search")}
          </label>
          <input
            id="not-found-q"
            name="q"
            type="search"
            className="min-h-11 w-full min-w-0 rounded-pk border border-pk-line-strong bg-pk-surface px-3 text-pk-ink"
          />
          <button type="submit" className={pkButtonVariants()}>
            {t("nav.search")}
          </button>
        </form>
        <ul className="flex flex-wrap items-center justify-center gap-3">
          <li>
            <a
              href={prefixLocale("/", locale)}
              className={pkButtonVariants({ variant: "primary" })}
              data-not-found-cta="primary"
            >
              {t("notFound.home")}
            </a>
          </li>
          <li>
            <a
              href={prefixLocale("/browse", locale)}
              className={pkButtonVariants({ variant: "secondary" })}
              data-not-found-cta="secondary"
            >
              {t("notFound.browse")}
            </a>
          </li>
        </ul>
      </main>
      <footer className="mt-auto border-t border-pk-line">
        <nav
          aria-label={legal("ui.legal")}
          className="mx-auto max-w-pk-wide px-4 text-xs text-pk-ink-muted sm:px-6"
        >
          <ul className="flex flex-wrap gap-x-3">
            {NOT_FOUND_LEGAL_SLUGS.map((slug) => (
              <li key={slug}>
                <a
                  href={prefixLocale(legalPath(slug), locale)}
                  className="pk-bar-link"
                >
                  {legal(`pages.${slug}.title`)}
                </a>
              </li>
            ))}
            <li>
              <a href={prefixLocale("/legal", locale)} className="pk-bar-link">
                {legal("ui.allPolicies")}
              </a>
            </li>
          </ul>
        </nav>
      </footer>
    </div>
  );
}

/**
 * Prompt 70 P1-2: the `(public)` group's not-found boundary, inside the
 * public shell (header from the layout; the layout hides its full footer
 * when `data-pk-not-found` is present, so this brings the slim one). A
 * prop-free client leaf for the same reason as `LocaleNotFound`.
 */
export function PublicNotFound() {
  const locale = parseLocale(useLocale());
  const t = useTranslations("prepkit.shell");
  const legal = useTranslations("prepkit.legal");
  const searchPath = prefixLocale(PREPKIT_PATHS.search, locale);
  return (
    <>
      <main
        id="main-content"
        tabIndex={-1}
        data-pk-not-found
        className="mx-auto w-full max-w-pk-content flex-1 px-4 py-10 outline-none sm:px-6"
      >
        <form
          role="search"
          method="get"
          action={searchPath}
          className="mb-6 flex w-full max-w-xl gap-2"
        >
          <label htmlFor="directory-not-found-q" className="sr-only">
            {t("nav.search")}
          </label>
          <input
            id="directory-not-found-q"
            name="q"
            type="search"
            className="min-h-11 w-full min-w-0 rounded-pk border border-pk-line-strong bg-pk-surface px-3 text-pk-ink"
          />
          <button type="submit" className={pkButtonVariants()}>
            {t("nav.search")}
          </button>
        </form>
        <StatePanel
          kind="notFound"
          headingLevel={1}
          title={t("boundary.notFoundTitle")}
          body={t("boundary.notFoundBody")}
          primaryAction={
            <a href={searchPath} className={pkButtonVariants()}>
              {t("boundary.publicHome")}
            </a>
          }
        />
      </main>
      <footer
        className="mt-auto border-t border-pk-line bg-pk-surface"
        data-pk-slim-footer
      >
        <nav
          aria-label={legal("ui.legal")}
          className="mx-auto max-w-pk-wide px-4 py-1 text-xs text-pk-ink-muted sm:px-6"
        >
          <ul className="flex flex-wrap items-center gap-x-3">
            <li>
              {t("footer.copyright", {
                year: String(new Date().getUTCFullYear()),
              })}
            </li>
            {SLIM_FOOTER_POLICIES.map((slug) => (
              <li key={slug}>
                <a
                  href={prefixLocale(legalPath(slug), locale)}
                  className="pk-bar-link"
                >
                  {legal(`pages.${slug}.title`)}
                </a>
              </li>
            ))}
            <li>
              <a href={prefixLocale("/legal", locale)} className="pk-bar-link">
                {legal("ui.allPolicies")}
              </a>
            </li>
          </ul>
        </nav>
      </footer>
    </>
  );
}
