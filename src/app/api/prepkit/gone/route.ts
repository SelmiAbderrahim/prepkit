import {
  localeConfigs,
  locales,
  parseLocale,
  prefixLocale,
} from "@/lib/i18n/config";
import { legalPath } from "@/lib/prepkit/legal";
import { notFoundTitle } from "@/lib/prepkit/metadata";
import { PREPKIT_HTTP_STATUS_HEADER } from "@/lib/prepkit/request-path";
import { escapeXml } from "@/lib/prepkit/seo";
import { getTranslations } from "next-intl/server";
export const dynamic = "force-dynamic";
/** Legal placement matrix, 404 row: these pages render outside the shells. */
const LEGAL_SLUGS = ["contact", "privacy", "terms"] as const;
const STYLE =
  "body{margin:0;font-family:system-ui,sans-serif;line-height:1.6;color:#1c1917;background:#fafaf9}main{max-width:36rem;margin:0 auto;padding:4rem 1.25rem}h1{font-size:1.75rem;line-height:1.25}form{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:.5rem;margin-block:1.5rem}label{grid-column:1/-1}input,button{min-height:44px;min-width:0;font:inherit}a{display:inline-flex;align-items:center;min-height:44px;min-width:44px;color:#115e59}nav ul{display:flex;flex-wrap:wrap;gap:0 1.25rem;margin:1.5rem 0 0;padding:0;list-style:none}footer{border-top:1px solid #d6d3d1;padding:.25rem 1.25rem;font-size:.875rem}footer nav{max-width:36rem;margin:0 auto}footer nav ul{margin:0}@media(prefers-color-scheme:dark){footer{border-color:#44403c}}@media(prefers-color-scheme:dark){body{color:#f5f5f4;background:#1c1917}a{color:#5eead4}}";
export async function GET(request: Request) {
  const url = new URL(request.url);
  const locale = parseLocale(
    url.searchParams.get("locale") ?? url.pathname.split("/")[1],
  );
  const t = await getTranslations({ locale, namespace: "prepkit" });
  const config = localeConfigs[locale];
  const statusHint = request.headers.get(PREPKIT_HTTP_STATUS_HEADER);
  const missing = statusHint
    ? statusHint === "404"
    : url.searchParams.get("kind") === "missing";
  const title = t(
    missing ? "shell.boundary.notFoundTitle" : "seo.removedTitle",
  );
  const body = t(missing ? "shell.boundary.notFoundBody" : "seo.removedBody");
  const legalLinks = LEGAL_SLUGS.map(
    (slug) =>
      `<li><a href="${prefixLocale(legalPath(slug), locale)}">${escapeXml(t(`legal.pages.${slug}.title`))}</a></li>`,
  ).join("");
  // Prompt 61 P4.5: the slim footer's legal and language entries. These
  // pages render outside the shells, so the language choice is a plain link
  // to each locale's home page.
  const languageLinks = locales
    .map((code) => {
      const option = localeConfigs[code];
      return `<li><a href="${prefixLocale("/", code)}" lang="${option.tag}" hreflang="${option.tag}" dir="${option.dir}"${code === locale ? ' aria-current="true"' : ""}>${escapeXml(option.name)}</a></li>`;
    })
    .join("");
  const footer = `<footer data-pk-slim-footer><nav aria-label="${escapeXml(t("shell.locale.label"))}"><ul><li><a href="${prefixLocale("/legal", locale)}">${escapeXml(t("legal.ui.allPolicies"))}</a></li>${languageLinks}</ul></nav></footer>`;
  return new Response(
    `<!doctype html><html lang="${config.tag}" dir="${config.dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeXml(notFoundTitle(title))}</title><style>${STYLE}</style></head><body><main id="main-content"><h1>${escapeXml(title)}</h1><p>${escapeXml(body)}</p><form role="search" action="/${locale}/search" method="get"><label for="q">${escapeXml(t("ui.search.label"))}</label><input id="q" name="q" type="search"><button type="submit">${escapeXml(t("ui.search.submit"))}</button></form><a href="/${locale}/browse">${escapeXml(t("directory.browse"))}</a><nav aria-label="${escapeXml(t("legal.ui.allPolicies"))}" data-legal-placement="links"><ul>${legalLinks}</ul></nav></main>${footer}</body></html>`,
    {
      status: missing ? 404 : 410,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex",
      },
    },
  );
}
