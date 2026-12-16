import {
  legalContentUpdatedAt,
  legalPath,
  legalSlugs,
} from "@/lib/prepkit/legal";
import { siteConfig } from "@/lib/seo/site";
const escapeXml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
export function GET() {
  const base = siteConfig.url.replace(/\/$/, "");
  const entries = ["/legal", ...legalSlugs.map(legalPath)].flatMap((path) =>
    siteConfig.locales.map((locale) => {
      const languages = [
        ...siteConfig.locales.map((other) => ({
          lang: siteConfig.localeConfigs[other].tag,
          locale: other,
        })),
        { lang: "x-default", locale: siteConfig.defaultLocale },
      ];
      return `<url><loc>${escapeXml(`${base}/${locale}${path}`)}</loc><lastmod>${legalContentUpdatedAt(path.slice(7))}</lastmod>${languages.map((other) => `<xhtml:link rel="alternate" hreflang="${other.lang}" href="${escapeXml(`${base}/${other.locale}${path}`)}"/>`).join("")}</url>`;
    }),
  );
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${entries.join("")}</urlset>`,
    { headers: { "Content-Type": "application/xml; charset=utf-8" } },
  );
}
