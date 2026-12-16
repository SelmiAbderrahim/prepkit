import "server-only";
import { SEO_FAMILIES, SITEMAP_PAGE_SIZE, escapeXml } from "@/lib/prepkit/seo";
import { type Locale, siteConfig } from "@/lib/seo/site";
import { type SeoEntry, seoEntries } from "./seo-discovery";

export function xmlResponse(body: string) {
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>${body}`, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "no-cache",
    },
  });
}

export function sitemapEntry(entry: SeoEntry, locale: Locale) {
  const base = siteConfig.url.replace(/\/$/, "");
  const links = [
    ...siteConfig.locales.map((other) => ({
      tag: siteConfig.localeConfigs[other].tag,
      locale: other,
    })),
    { tag: "x-default", locale: siteConfig.defaultLocale },
  ];
  return `<url><loc>${escapeXml(`${base}/${locale}${entry.path}`)}</loc>${entry.updatedAt ? `<lastmod>${escapeXml(entry.updatedAt)}</lastmod>` : ""}${links.map((other) => `<xhtml:link rel="alternate" hreflang="${other.tag}" href="${escapeXml(`${base}/${other.locale}${entry.path}`)}"/>`).join("")}</url>`;
}

export async function sitemapIndex() {
  const entries = await seoEntries();
  const base = siteConfig.url.replace(/\/$/, "");
  const shards = SEO_FAMILIES.flatMap((family) => {
    const count = entries.filter((entry) => entry.family === family).length;
    return siteConfig.locales.flatMap((locale) =>
      Array.from(
        { length: Math.max(1, Math.ceil(count / SITEMAP_PAGE_SIZE)) },
        (_, page) =>
          `<sitemap><loc>${base}/sitemaps/${family}-${locale}-${page}.xml</loc></sitemap>`,
      ),
    );
  });
  return xmlResponse(
    `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${shards.join("")}<sitemap><loc>${base}/image-sitemap.xml</loc></sitemap></sitemapindex>`,
  );
}

export async function sitemapShard(shard: string) {
  const match =
    /^(pages|listings|companies|questions|roadmaps|programmatic|legal)-(en|es|fr|de|ar|ru|zh|ja)-(0|[1-9]\d*)\.xml$/.exec(
      shard,
    );
  if (!match)
    return new Response(null, {
      status: 404,
      headers: { "X-Robots-Tag": "noindex" },
    });
  const entries = (await seoEntries()).filter(
    (entry) => entry.family === match[1],
  );
  const page = Number(match[3]);
  if (
    !Number.isSafeInteger(page) ||
    page >= Math.max(1, Math.ceil(entries.length / SITEMAP_PAGE_SIZE))
  )
    return new Response(null, {
      status: 404,
      headers: { "X-Robots-Tag": "noindex" },
    });
  return xmlResponse(
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${entries
      .slice(page * SITEMAP_PAGE_SIZE, (page + 1) * SITEMAP_PAGE_SIZE)
      .map((entry) => sitemapEntry(entry, match[2] as Locale))
      .join("")}</urlset>`,
  );
}
