import { PageLicenses } from "@/components/prepkit/page-licenses";
import { roadmapNoticeSource } from "@/lib/prepkit/license-notices";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";

import { pkButtonVariants } from "@/components/prepkit/button";
import { FavoriteToggle } from "@/components/prepkit/detail/favorite-toggle";
import { MemberActionsBoundary } from "@/components/prepkit/detail/member-boundary";
import { HubGuide } from "@/components/prepkit/hub-guide";
import { SourceLanguageNotice } from "@/components/prepkit/notices";
import { PathPickerEntry } from "@/components/prepkit/path-picker/path-picker-page";
import { RoadmapCard } from "@/components/prepkit/roadmap-card";
import { StatePanel } from "@/components/prepkit/state-panel";
import { JsonLd } from "@/components/seo/json-ld";
import { type Locale, parseLocale, prefixLocale } from "@/lib/i18n/config";
import { guideTarget } from "@/lib/prepkit/guide/entry";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { PREPKIT_PATHS } from "@/lib/prepkit/navigation";
import { breadcrumbJsonLd, itemListJsonLd } from "@/lib/seo/jsonld";
import {
  type RoadmapIndexItem,
  readRoadmapIndex,
} from "@/server/prepkit/roadmap-pages";

/**
 * Public roadmap index (prompt 61 P1.4). Server-rendered from approved
 * roadmaps; each card links to the role page that embeds the roadmap, or to
 * the roadmap's own URL on the role route. The (directory) group has no
 * `loading.tsx` on purpose: a streamed loading shell would move metadata out
 * of the document head, so the page renders complete HTML in one response.
 */
export const revalidate = 60;

type Props = { params: Promise<{ locale: string }> };

async function load(): Promise<
  { kind: "ok"; items: RoadmapIndexItem[] } | { kind: "error" }
> {
  try {
    return { kind: "ok", items: (await readRoadmapIndex()).items };
  } catch {
    return { kind: "error" };
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.roadmaps" });
  const result = await load();
  return prepkitMetadata({
    locale,
    path: PREPKIT_PATHS.roadmaps,
    title: t("metaTitle"),
    description: t("metaDescription"),
    // An empty or unreadable index is not an index target.
    visibility:
      result.kind === "ok" && result.items.length > 0 ? "public" : "utility",
  });
}

export default async function RoadmapIndexPage({ params }: Props) {
  const locale: Locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.roadmaps" });
  // The role guide hub's intro, how-built note and FAQ live with the other
  // family hubs' copy.
  const hubs = await getTranslations({
    locale,
    namespace: "prepkit.directory.hubs",
  });
  const result = await load();
  const indexPath = prefixLocale(PREPKIT_PATHS.roadmaps, locale);
  return (
    <MemberActionsBoundary locale={locale}>
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-pk-content flex-1 space-y-6 px-4 py-8 outline-none sm:px-6"
      >
        <JsonLd
          data={breadcrumbJsonLd([
            { name: "PrepKit", url: prefixLocale("/", locale) },
            {
              name: t("heading"),
              url: prefixLocale(PREPKIT_PATHS.roadmaps, locale),
            },
          ])}
        />
        {result.kind === "ok" && result.items.length ? (
          <JsonLd
            data={itemListJsonLd(
              result.items.map((item) => ({
                name: item.title,
                url: prefixLocale(item.href, locale),
              })),
            )}
          />
        ) : null}
        <header className="max-w-pk-prose space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight text-pk-ink">
            {t("heading")}
          </h1>
          <p className="text-sm text-pk-ink-muted">{hubs("role.intro")}</p>
        </header>
        {result.kind === "ok" && result.items.length
          ? await PathPickerEntry({ locale })
          : null}
        {result.kind === "error" ? (
          <StatePanel
            kind="error"
            live
            title={t("errorTitle")}
            body={t("errorBody")}
            primaryAction={
              <a href={indexPath} className={pkButtonVariants()}>
                {t("retry")}
              </a>
            }
          />
        ) : result.items.length === 0 ? (
          <StatePanel
            kind="empty"
            title={t("emptyTitle")}
            body={t("emptyBody")}
            primaryAction={
              <Link
                href={prefixLocale(PREPKIT_PATHS.search, locale)}
                className={pkButtonVariants()}
              >
                {t("emptyAction")}
              </Link>
            }
          />
        ) : (
          <section aria-labelledby="pk-roadmap-list" className="space-y-4">
            <div className="flex flex-col gap-1">
              <h2
                id="pk-roadmap-list"
                className="text-base font-semibold text-pk-ink"
              >
                {t("listHeading")}
              </h2>
              <p className="text-sm text-pk-ink-muted">
                {t("count", { count: result.items.length })}
              </p>
              <SourceLanguageNotice locale={locale} />
            </div>
            <ul
              className="grid gap-4 md:grid-cols-2"
              {...guideTarget("roadmaps.list")}
            >
              {result.items.map((item) => (
                <li key={item.id} className="flex min-w-0">
                  <RoadmapCard
                    locale={locale}
                    noticeOnPage
                    className="w-full"
                    roadmap={item}
                    href={item.href}
                    save={
                      <FavoriteToggle
                        locale={locale}
                        targetType="roadmap"
                        targetId={item.id}
                        title={item.title}
                      />
                    }
                  />
                </li>
              ))}
            </ul>
          </section>
        )}
        {result.kind === "ok"
          ? await HubGuide({
              locale,
              family: "role",
              showFaq: result.items.length > 0,
            })
          : null}
        {
          await PageLicenses({
            locale,
            sources:
              result.kind === "ok" ? result.items.map(roadmapNoticeSource) : [],
          })
        }
      </main>
    </MemberActionsBoundary>
  );
}
