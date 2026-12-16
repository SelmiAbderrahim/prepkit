import { env } from "@/lib/env";
import { siteConfig } from "@/lib/seo/site";
import "server-only";

import ar from "@/../messages/ar.json";
import de from "@/../messages/de.json";
import en from "@/../messages/en.json";
import es from "@/../messages/es.json";
import fr from "@/../messages/fr.json";
import ja from "@/../messages/ja.json";
import ru from "@/../messages/ru.json";
import zh from "@/../messages/zh.json";
import type { Locale } from "@/lib/i18n/config";

import { type RenderedEmail, escapeHtml, wrapHtml, wrapText } from "./layout";

/**
 * Newsletter emails (prompt 41): the double opt-in confirmation, the
 * unsubscribe receipt, and the issue template with its optional sponsor
 * slot. Every message carries a working manage/unsubscribe link, a
 * plain-text body, and RTL-safe HTML from the shared layout.
 */

type NewsletterEmailStrings = {
  footer: string;
  manageLink: string;
  unsubscribe: string;
  confirm: {
    subject: string;
    preheader: string;
    heading: string;
    body: string;
    cta: string;
    expires: string;
    ignore: string;
  };
  unsubscribed: {
    subject: string;
    preheader: string;
    heading: string;
    body: string;
    cta: string;
  };
  issue: {
    sponsorLabel: string;
    why: string;
  };
};

const catalogs = { en, es, fr, de, ar, ru, zh, ja } as const;

function strings(locale: Locale): NewsletterEmailStrings {
  return (
    catalogs[locale].prepkit as unknown as {
      growth: { emails: NewsletterEmailStrings };
    }
  ).growth.emails;
}

function button(label: string, url: string): string {
  return `<p><a class="button" href="${escapeHtml(url)}">${escapeHtml(label)}</a></p>`;
}

function link(label: string, url: string): string {
  return `<a href="${escapeHtml(url)}">${escapeHtml(label)}</a>`;
}

function envelope(
  locale: Locale,
  subject: string,
  preheader: string,
  bodyHtml: string,
  bodyText: string,
): RenderedEmail {
  const legal = catalogs[locale].prepkit.legal;
  const policyLinks = (["newsletter", "privacy", "contact"] as const).map(
    (slug) => ({
      title: legal.pages[slug].title,
      url: `${siteConfig.url}/${locale}/legal/${slug}`,
    }),
  );
  // Prompt 62 P0-2: a missing operator fact is left out, never announced as
  // unconfirmed; production cannot start without it.
  const sender = [env.PREPKIT_LEGAL_ENTITY, env.PREPKIT_LEGAL_ADDRESS]
    .filter(Boolean)
    .join(" · ");
  const layout = {
    locale,
    preheader,
    bodyHtml: `${bodyHtml}<p class="muted">${policyLinks.map((item) => link(item.title, item.url)).join(" · ")}</p>${sender ? `<p class="muted">${escapeHtml(sender)}</p>` : ""}`,
    bodyText: `${bodyText}\n\n${policyLinks.map((item) => `${item.title}: ${item.url}`).join("\n")}${sender ? `\n${sender}` : ""}`,
    companyName: "PrepKit",
    footerText: strings(locale).footer,
  };
  return { subject, html: wrapHtml(layout), text: wrapText(layout) };
}

export function renderNewsletterConfirmation(input: {
  locale: Locale;
  confirmUrl: string;
  manageUrl: string;
  unsubscribeUrl: string;
}): RenderedEmail {
  const all = strings(input.locale);
  const copy = all.confirm;
  return envelope(
    input.locale,
    copy.subject,
    copy.preheader,
    [
      `<h1>${escapeHtml(copy.heading)}</h1>`,
      `<p>${escapeHtml(copy.body)}</p>`,
      button(copy.cta, input.confirmUrl),
      `<p class="muted">${escapeHtml(copy.expires)}</p>`,
      `<p class="muted">${escapeHtml(copy.ignore)}</p>`,
      `<p class="muted">${link(all.manageLink, input.manageUrl)} · ${link(all.unsubscribe, input.unsubscribeUrl)}</p>`,
    ].join("\n"),
    [
      copy.heading,
      "",
      copy.body,
      "",
      `${copy.cta}: ${input.confirmUrl}`,
      "",
      copy.expires,
      copy.ignore,
      "",
      `${all.manageLink}: ${input.manageUrl}`,
      `${all.unsubscribe}: ${input.unsubscribeUrl}`,
    ].join("\n"),
  );
}

export function renderNewsletterUnsubscribed(input: {
  locale: Locale;
  subscribeUrl: string;
}): RenderedEmail {
  const copy = strings(input.locale).unsubscribed;
  return envelope(
    input.locale,
    copy.subject,
    copy.preheader,
    [
      `<h1>${escapeHtml(copy.heading)}</h1>`,
      `<p>${escapeHtml(copy.body)}</p>`,
      `<p>${link(copy.cta, input.subscribeUrl)}</p>`,
    ].join("\n"),
    [
      copy.heading,
      "",
      copy.body,
      "",
      `${copy.cta}: ${input.subscribeUrl}`,
    ].join("\n"),
  );
}

export type NewsletterIssueSponsor = {
  name: string;
  url: string;
  disclosure: string;
};

/**
 * The issue template. The sponsor slot renders only for a real,
 * named sponsor with its disclosure; without one it renders
 * nothing. There is no subscriber count or "as featured in" line. PrepKit
 * does not send issues in this release; this is the reviewed template.
 */
export function renderNewsletterIssue(input: {
  locale: Locale;
  subject: string;
  preheader: string;
  heading: string;
  intro: string;
  items: Array<{ title: string; url: string; note: string }>;
  sponsor: NewsletterIssueSponsor | null;
  manageUrl: string;
  unsubscribeUrl: string;
}): RenderedEmail {
  const all = strings(input.locale);
  const sponsorHtml = input.sponsor
    ? [
        '<table role="presentation"><tr><td>',
        `<p class="muted">${escapeHtml(all.issue.sponsorLabel)}</p>`,
        `<p>${link(input.sponsor.name, input.sponsor.url)}</p>`,
        `<p class="muted">${escapeHtml(input.sponsor.disclosure)}</p>`,
        "</td></tr></table>",
      ].join("")
    : "";
  const sponsorText = input.sponsor
    ? [
        `${all.issue.sponsorLabel}: ${input.sponsor.name} ${input.sponsor.url}`,
        input.sponsor.disclosure,
        "",
      ]
    : [];
  return envelope(
    input.locale,
    input.subject,
    input.preheader,
    [
      `<h1>${escapeHtml(input.heading)}</h1>`,
      `<p>${escapeHtml(input.intro)}</p>`,
      ...input.items.map(
        (item) =>
          `<p>${link(item.title, item.url)}<br>${escapeHtml(item.note)}</p>`,
      ),
      sponsorHtml,
      `<p class="muted">${escapeHtml(all.issue.why)}</p>`,
      `<p class="muted">${link(all.manageLink, input.manageUrl)} · ${link(all.unsubscribe, input.unsubscribeUrl)}</p>`,
    ]
      .filter(Boolean)
      .join("\n"),
    [
      input.heading,
      "",
      input.intro,
      "",
      ...input.items.flatMap((item) => [
        `${item.title}: ${item.url}`,
        item.note,
        "",
      ]),
      ...sponsorText,
      all.issue.why,
      `${all.manageLink}: ${input.manageUrl}`,
      `${all.unsubscribe}: ${input.unsubscribeUrl}`,
    ].join("\n"),
  );
}
