import { directoryPath } from "@/lib/prepkit/directory-pages";
import { siteConfig } from "@/lib/seo/site";
import { directoryIndex } from "@/server/prepkit/directory-pages";

// Recheck publication on each request; only the revision-keyed page data is
// cached. A cached XML response could keep a withdrawn page discoverable.
export const revalidate = 0;
const XML_ENTITIES: Record<string, string> = {
  "<": "&lt;",
  ">": "&gt;",
  "&": "&amp;",
  '"': "&quot;",
  "'": "&apos;",
};
const escapeXml = (value: string) =>
  value.replace(/[<>&"']/g, (char) => XML_ENTITIES[char] as string);
export async function GET() {
  const pages = await directoryIndex();
  const paths = [
    { path: "/browse", updatedAt: null },
    ...pages.map((page) => ({
      path: directoryPath(page.family, page.slug),
      updatedAt: page.updatedAt,
    })),
  ];
  const entries = paths.flatMap(({ path, updatedAt }) =>
    siteConfig.locales.map((locale) => {
      const alternates = [
        ...siteConfig.locales.map(
          (other) =>
            `<xhtml:link rel="alternate" hreflang="${siteConfig.localeConfigs[other].tag}" href="${escapeXml(`${siteConfig.url}/${other}${path}`)}"/>`,
        ),
        `<xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(`${siteConfig.url}/${siteConfig.defaultLocale}${path}`)}"/>`,
      ].join("");
      return `<url><loc>${escapeXml(`${siteConfig.url}/${locale}${path}`)}</loc>${updatedAt ? `<lastmod>${updatedAt}</lastmod>` : ""}${alternates}</url>`;
    }),
  );
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${entries.join("")}</urlset>`,
    { headers: { "Content-Type": "application/xml; charset=utf-8" } },
  );
}
