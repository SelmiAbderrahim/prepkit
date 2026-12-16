import "server-only";

import type { Locale } from "@/lib/i18n/config";
import { stringsFor } from "../i18n";
import { type RenderedEmail, escapeHtml, wrapHtml, wrapText } from "./layout";

export interface MagicLinkInput {
  locale: Locale;
  signInUrl: string;
}

export function renderMagicLink(input: MagicLinkInput): RenderedEmail {
  const s = stringsFor(input.locale);

  const bodyHtml = `
    <h1>${escapeHtml(s.magicLink.heading)}</h1>
    <p>${escapeHtml(s.magicLink.body)}</p>
    <p style="margin-top:20px;">
      <a class="button" href="${escapeHtml(input.signInUrl)}">${escapeHtml(s.magicLink.cta)}</a>
    </p>
    <p class="muted">${escapeHtml(s.magicLink.ignoreNote)}</p>
  `;

  const bodyText = [
    s.magicLink.heading,
    "",
    s.magicLink.body,
    "",
    `${s.magicLink.cta}: ${input.signInUrl}`,
    "",
    s.magicLink.ignoreNote,
  ].join("\n");

  return {
    subject: s.magicLink.subject,
    html: wrapHtml({
      locale: input.locale,
      preheader: s.magicLink.preheader,
      bodyHtml,
      bodyText,
    }),
    text: wrapText({
      locale: input.locale,
      preheader: s.magicLink.preheader,
      bodyHtml,
      bodyText,
    }),
  };
}
