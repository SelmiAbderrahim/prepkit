import { and, desc, eq } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

import type { Locale } from "@/lib/i18n/config";
import { CATEGORY_REGISTRY } from "@/lib/prepkit/registries";
import { registryMessageKey } from "@/lib/prepkit/shell";
import { db } from "@/server/db/client";
import { listings } from "@/server/db/schema";
import { listingBySlug, searchListings } from "@/server/prepkit/listing-search";
import { pkButtonVariants } from "./button";
import { InstantSearch } from "./instant-search";
import { ListingCard } from "./listing-card";
import { PageLicenses } from "./page-licenses";
import { SearchBar } from "./search-bar";
import { StatePanel } from "./state-panel";

export async function DirectorySearch({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "prepkit.directory" });
  return (
    <InstantSearch>
      <SearchBar
        locale={locale}
        id="directory-discovery"
        size="lg"
        label={t("browse")}
      />
    </InstantSearch>
  );
}
export async function FeaturedCategories({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "prepkit" });
  const result = await searchListings(db, { query: "", limit: 1 });
  const visible = CATEGORY_REGISTRY.filter((category) =>
    result.facets.some(
      (facet) =>
        facet.facet === "category" &&
        facet.value === category.id &&
        facet.count > 0,
    ),
  );
  if (visible.length === 0) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">{t("directory.categories")}</h2>
      <ul className="flex flex-wrap gap-4">
        {visible.map((category) => (
          <li key={category.id}>
            <Link
              prefetch={false}
              className="inline-flex min-h-11 min-w-11 items-center underline"
              href={`/${locale}/categories/${category.slug}`}
            >
              {t(`registries.${registryMessageKey(category.nameKey)}`)}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
export async function LatestApprovedListings({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "prepkit.directory" });
  const rows = await db
    .select({ slug: listings.slug })
    .from(listings)
    .where(and(eq(listings.status, "approved")))
    .orderBy(desc(listings.updatedAt), desc(listings.id))
    .limit(6);
  const items = await Promise.all(
    rows.map((row) => listingBySlug(db, row.slug)),
  );
  if (items.length === 0) {
    const search = await getTranslations({
      locale,
      namespace: "prepkit.search",
    });
    const shell = await getTranslations({
      locale,
      namespace: "prepkit.shell.footer",
    });
    return (
      <StatePanel
        kind="empty"
        title={search("emptyCatalogTitle")}
        body={search("emptyCatalogBody")}
        primaryAction={
          <Link href={`/${locale}/submit`} className={pkButtonVariants()}>
            {shell("submit")}
          </Link>
        }
      />
    );
  }
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">{t("latest")}</h2>
      <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {items.map((item) => (
          <li
            key={item.id}
            className="min-w-0 [content-visibility:auto] [contain-intrinsic-block-size:auto_38rem]"
          >
            <ListingCard
              locale={locale}
              noticeOnPage
              detailHref={`/${locale}/listings/${item.slug}`}
              listing={{
                ...item,
                attribution: {
                  ...item.attribution,
                  license: item.license,
                  sourceRepo: item.sourceRepo,
                  sourceCommit: item.sourceCommit,
                  lastSynced: item.lastSynced,
                },
              }}
            />
          </li>
        ))}
      </ul>
      {
        await PageLicenses({
          locale,
          sources: items.map((item) => ({
            notice: item.attribution.notice,
            license: item.license,
            party: item.attribution.party,
          })),
        })
      }
    </section>
  );
}
