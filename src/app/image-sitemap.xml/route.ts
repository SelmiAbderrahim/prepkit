import { escapeXml } from "@/lib/prepkit/seo";
import { siteConfig } from "@/lib/seo/site";
import { xmlResponse } from "@/server/prepkit/seo-sitemap";

export const dynamic = "force-dynamic";
export function GET() {
  const base = siteConfig.url.replace(/\/$/, "");
  // Listing records have no licensed image field. Do not invent image URLs or
  // copy publisher artwork. The existing first-party cards are image assets.
  return xmlResponse(
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">${siteConfig.locales.map((locale) => `<url><loc>${base}/${locale}</loc><image:image><image:loc>${escapeXml(`${base}/${locale}/og`)}</image:loc></image:image></url>`).join("")}</urlset>`,
  );
}
