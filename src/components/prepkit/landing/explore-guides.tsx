import { ArrowRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { directoryHubPath } from "@/lib/prepkit/directory-pages";
import type { PublishedGuideHub } from "@/server/prepkit/landing";

import { LANDING_CONTAINER } from "./section";

/**
 * Content-depth program (2026-12-10): a compact, server-rendered row of
 * links to the guide hubs that have published pages, with the real page
 * count of each. No images and no client JavaScript; the page places it
 * below the fold. With no published hub (or an unavailable read) it renders
 * nothing, so the home page never links an empty `noindex` hub.
 */
export async function ExploreGuides({
  locale,
  hubs,
}: {
  locale: Locale;
  hubs: readonly PublishedGuideHub[];
}) {
  if (hubs.length === 0) return null;
  const t = await getTranslations({
    locale,
    namespace: "prepkit.landing.guides",
  });
  const titles = await getTranslations({
    locale,
    namespace: "prepkit.directory.hubs",
  });
  return (
    <section
      id="pk-landing-guides"
      aria-labelledby="pk-landing-guides-heading"
      className="scroll-mt-24 py-8 lg:py-10"
    >
      <div className={LANDING_CONTAINER}>
        <h2
          id="pk-landing-guides-heading"
          className="text-xl font-semibold tracking-tight text-pk-ink sm:text-2xl"
        >
          {t("title")}
        </h2>
        <p className="mt-2 max-w-2xl text-sm text-pk-ink-muted sm:text-base">
          {t("lede")}
        </p>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {hubs.map((hub) => (
            <li key={hub.family}>
              <Link
                prefetch={false}
                href={prefixLocale(directoryHubPath(hub.family), locale)}
                className="flex min-h-11 items-center justify-between gap-3 rounded-pk-lg border border-pk-line bg-pk-surface px-4 py-3 hover:border-pk-line-strong"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium text-pk-ink">
                    {titles(`${hub.family}.title`)}
                  </span>
                  <span className="text-sm text-pk-ink-muted">
                    {t("pages", { count: hub.pages })}
                  </span>
                </span>
                <ArrowRight
                  aria-hidden
                  className="size-4 shrink-0 text-pk-ink-muted rtl:rotate-180"
                />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
