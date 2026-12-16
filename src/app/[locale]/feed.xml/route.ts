import { isLocale } from "@/lib/i18n/config";
import { directoryPath } from "@/lib/prepkit/directory-pages";
import { escapeXml } from "@/lib/prepkit/seo";
import { siteConfig } from "@/lib/seo/site";
import { directoryIndex } from "@/server/prepkit/directory-pages";
import { seoListings } from "@/server/prepkit/seo-discovery";
import { xmlResponse } from "@/server/prepkit/seo-sitemap";
import { getTranslations } from "next-intl/server";

export const dynamic = "force-dynamic";
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ locale: string }> },
) {
  const { locale } = await params;
  if (!isLocale(locale))
    return new Response(null, {
      status: 404,
      headers: { "X-Robots-Tag": "noindex" },
    });
  const t = await getTranslations({ locale, namespace: "prepkit.seo" });
  // 3x prompt 14: approved directory pages join the feed, dated by their
  // editorial review, alongside newly published listings.
  const guides = (await directoryIndex()).map((page) => ({
    title: page.editorial.copies[locale]?.title ?? page.slug,
    path: directoryPath(page.family, page.slug),
    publishedAt: page.editorial.reviewedAt,
  }));
  const rows = (await seoListings())
    .filter((row) => row.publishedAt)
    .map((row) => ({
      title: row.title,
      path: `/listings/${row.slug}`,
      publishedAt: row.publishedAt as string,
    }));
  const items = [...guides, ...rows]
    .sort(
      (a, b) =>
        Date.parse(b.publishedAt) - Date.parse(a.publishedAt) ||
        a.path.localeCompare(b.path),
    )
    .slice(0, 50);
  const base = `${siteConfig.url.replace(/\/$/, "")}/${locale}`;
  return xmlResponse(
    `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${escapeXml(t("feedTitle"))}</title><link>${base}/browse</link><description>${escapeXml(t("feedDescription"))}</description><language>${siteConfig.localeConfigs[locale].tag}</language><atom:link href="${base}/feed.xml" rel="self" type="application/rss+xml"/>${items.map((row) => `<item><title>${escapeXml(row.title)}</title><link>${base}${row.path}</link><guid isPermaLink="true">${base}${row.path}</guid><pubDate>${new Date(row.publishedAt).toUTCString()}</pubDate></item>`).join("")}</channel></rss>`,
  );
}
