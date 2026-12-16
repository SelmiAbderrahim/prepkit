import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";

import { JsonLd } from "@/components/seo/json-ld";
import { type Locale, parseLocale, prefixLocale } from "@/lib/i18n/config";
import {
  type DirectoryFamily,
  directoryHubPath,
  directoryPath,
} from "@/lib/prepkit/directory-pages";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { breadcrumbJsonLd, itemListJsonLd } from "@/lib/seo/jsonld";
import { directoryIndex } from "@/server/prepkit/directory-pages";
import { pkButtonVariants } from "./button";
import { GuestSyncOffer } from "./detail/guest-sync-offer";
import { LazyFavoriteToggle } from "./detail/lazy-favorite-toggle";
import { MemberActionsBoundary } from "./detail/member-boundary";
import { HubGuide } from "./hub-guide";
import { StatePanel } from "./state-panel";

/**
 * 3x prompt 14: one hub per programmatic family (`/best`, `/topics`,
 * `/companies`, `/languages`; role pages live on the `/roadmaps` index).
 * A hub lists only approved pages that pass the runtime thin-page guard,
 * because it reads the same `directoryIndex`. An empty hub is a `noindex,
 * follow` utility page and stays out of discovery.
 */
export type HubFamily = Exclude<DirectoryFamily, "role">;
type HubProps = { params: Promise<{ locale: string }> };

async function hubPages(family: HubFamily, locale: Locale) {
  return (await directoryIndex())
    .filter((page) => page.family === family)
    .map((page) => ({
      slug: page.slug,
      title: page.editorial.copies[locale]?.title ?? page.slug,
      description: page.editorial.copies[locale]?.description ?? "",
      // Prompt 61 P4.3: company cards save the company itself.
      companyId: page.company?.id ?? null,
      // The counts the thin-page guard already read for this page.
      counts: {
        resources: page.listings.length,
        questions: page.questions.length,
        practice: page.originalQuestions.length,
      },
    }))
    .sort((a, b) => a.title.localeCompare(b.title, locale));
}

export async function directoryHubMetadata(
  family: HubFamily,
  { params }: HubProps,
): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.directory.hubs",
  });
  const pages = await hubPages(family, locale);
  return prepkitMetadata({
    locale,
    path: directoryHubPath(family),
    title: t(`${family}.title`),
    description: t(`${family}.description`),
    visibility: pages.length ? "public" : "utility",
  });
}

export async function DirectoryHub({
  family,
  params,
}: HubProps & { family: HubFamily }) {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.directory.hubs",
  });
  const pages = await hubPages(family, locale);
  const hubUrl = prefixLocale(directoryHubPath(family), locale);
  const saveable = pages.some((page) => page.companyId);
  const hub = (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-pk-content space-y-6 px-4 py-8 outline-none sm:px-6"
    >
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "PrepKit", url: prefixLocale("/", locale) },
          { name: t(`${family}.title`), url: hubUrl },
        ])}
      />
      {pages.length ? (
        <JsonLd
          data={itemListJsonLd(
            pages.map((page) => ({
              name: page.title,
              url: prefixLocale(directoryPath(family, page.slug), locale),
            })),
          )}
        />
      ) : null}
      <header className="max-w-pk-prose space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t(`${family}.title`)}
        </h1>
        <p className="text-pk-ink-muted">{t(`${family}.intro`)}</p>
      </header>
      {/* Prompt 61 P4.3: companies saved here before sign-in merge here. */}
      {saveable ? <GuestSyncOffer /> : null}
      {pages.length ? (
        <ul className="grid gap-4 md:grid-cols-2">
          {pages.map((page) => (
            <li
              key={page.slug}
              className="rounded-pk-lg border border-pk-line p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <Link
                  prefetch={false}
                  className="inline-flex min-h-11 min-w-11 items-center font-semibold underline"
                  href={prefixLocale(directoryPath(family, page.slug), locale)}
                >
                  {page.title}
                </Link>
                {page.companyId ? (
                  <LazyFavoriteToggle
                    locale={locale}
                    targetType="company"
                    targetId={page.companyId}
                    title={page.title}
                  />
                ) : null}
              </div>
              <p className="text-sm text-pk-ink-muted">{page.description}</p>
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-pk-xs text-pk-ink-muted">
                {COUNT_KEYS.filter((key) => page.counts[key] > 0).map((key) => (
                  <li key={key}>
                    {t(`counts.${key}`, { count: page.counts[key] })}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      ) : (
        <StatePanel
          kind="empty"
          title={t("emptyTitle")}
          body={t("emptyBody")}
          primaryAction={
            <Link
              href={prefixLocale("/browse", locale)}
              className={pkButtonVariants()}
            >
              {t("emptyAction")}
            </Link>
          }
        />
      )}
      {await HubGuide({ locale, family, showFaq: pages.length > 0 })}
      <nav aria-label={t("otherHubs")} className="space-y-2">
        <h2 className="text-lg font-semibold">{t("otherHubs")}</h2>
        <ul className="flex flex-wrap gap-x-6">
          {HUB_LINKS.filter((link) => link.family !== family).map((link) => (
            <li key={link.family}>
              <Link
                prefetch={false}
                className="inline-flex min-h-11 min-w-11 items-center underline"
                href={prefixLocale(link.path, locale)}
              >
                {t(`${link.family}.title`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </main>
  );
  return saveable ? (
    <MemberActionsBoundary locale={locale}>{hub}</MemberActionsBoundary>
  ) : (
    hub
  );
}

/** Card counts, in display order; a zero count is not shown. */
const COUNT_KEYS = ["resources", "questions", "practice"] as const;

/** Every family hub, including the role roadmap index. */
export const HUB_LINKS: ReadonlyArray<{
  family: DirectoryFamily;
  path: string;
}> = [
  { family: "best", path: directoryHubPath("best") },
  { family: "role", path: directoryHubPath("role") },
  { family: "topic", path: directoryHubPath("topic") },
  { family: "company", path: directoryHubPath("company") },
  { family: "language", path: directoryHubPath("language") },
];
