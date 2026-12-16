import "server-only";

import { type Locale, localeConfigs } from "@/lib/i18n/config";
import { stringsFor } from "../i18n";

/**
 * Shared HTML+text envelope for every transactional email.
 *
 * We do NOT use React Email — its runtime would pull a 100kb+ JSX
 * renderer into the API image for three table templates. Plain
 * string-built HTML with table-based layout renders identically in
 * Gmail/Outlook/Apple Mail and stays under 4kb per send (well below
 * the Gmail 102kb clip threshold).
 *
 * The renderer is RTL-aware via `dir="rtl"` on the root `<html>` for
 * Arabic, set from `localeConfigs[locale].dir`. CSS uses logical
 * `padding-inline-start` / `text-align: start` so mirroring is
 * automatic — never raw `left`/`right` that breaks in `ar`.
 */

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface LayoutInput {
  locale: Locale;
  /** Preheader text — first ~90 chars shown by inbox listings. */
  preheader: string;
  /** Inner HTML markup; treat as trusted (template-built). */
  bodyHtml: string;
  /** Plain-text equivalent body. */
  bodyText: string;
  /** Optional product-name override; the default footer company is PrepKit. */
  companyName?: string;
  footerText?: string;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export function wrapHtml(input: LayoutInput): string {
  const cfg = localeConfigs[input.locale];
  const dir = cfg.dir;
  const lang = cfg.tag;
  const strings = stringsFor(input.locale);
  const company = escapeHtml(input.companyName ?? strings.common.footerCompany);
  const footer = escapeHtml(
    input.footerText ?? strings.common.footerTransactional,
  );
  const preheader = escapeHtml(input.preheader);

  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${company}</title>
    <style>
      body { margin:0; background:#f5f5f7; color:#0a0a0a; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; }
      .container { max-width:560px; margin:0 auto; padding:24px; }
      .card { background:#fff; border:1px solid #e5e5e7; border-radius:12px; padding:24px; }
      .button { display:inline-block; background:#0a0a0a; color:#fff !important; padding:12px 20px; border-radius:8px; text-decoration:none; font-weight:600; }
      .muted { color:#6b6b70; font-size:12px; line-height:1.5; }
      h1 { font-size:20px; margin:0 0 16px; }
      p { line-height:1.5; margin:0 0 12px; }
      table { width:100%; border-collapse:collapse; margin:12px 0; }
      th, td { padding:8px 0; text-align:start; border-bottom:1px solid #eee; font-size:14px; }
      .preheader { display:none !important; visibility:hidden; opacity:0; height:0; width:0; overflow:hidden; mso-hide:all; }
    </style>
  </head>
  <body>
    <span class="preheader">${preheader}</span>
    <div class="container">
      <div class="card">
        ${input.bodyHtml}
      </div>
      <p class="muted" style="margin-top:16px; text-align:start;">${footer}</p>
      <p class="muted" style="text-align:start;">© ${company}</p>
    </div>
  </body>
</html>`;
}

export function wrapText(input: LayoutInput): string {
  const strings = stringsFor(input.locale);
  return `${input.bodyText.trimEnd()}\n\n---\n${input.footerText ?? strings.common.footerTransactional}\n© ${input.companyName ?? strings.common.footerCompany}\n`;
}
