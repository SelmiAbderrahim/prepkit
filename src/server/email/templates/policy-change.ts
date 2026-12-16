import "server-only";

import { createTranslator } from "next-intl";

import ar from "@/../messages/ar.json";
import de from "@/../messages/de.json";
import en from "@/../messages/en.json";
import es from "@/../messages/es.json";
import fr from "@/../messages/fr.json";
import ja from "@/../messages/ja.json";
import ru from "@/../messages/ru.json";
import zh from "@/../messages/zh.json";
import { type Locale, localeConfigs } from "@/lib/i18n/config";
import { absoluteSiteUrl } from "@/lib/seo/site";

import { type RenderedEmail, escapeHtml, wrapHtml, wrapText } from "./layout";

const catalogs = { en, es, fr, de, ar, ru, zh, ja } as const;

export type PolicyChangeEmailItem = {
  company: string;
  field:
    | "allowsAI"
    | "verificationStatus"
    | "policySourceUrl"
    | "sourcePublishedAt";
  oldValue: string | null;
  newValue: string | null;
  sourceUrl: string | null;
  sourceDate: string | null;
  publishedAt: string;
  /** Human-written, kept in its source language. */
  note: string | null;
  noteLocale: string;
  /** Site path of the company's history, without the locale. */
  companyUrlPath: string;
};

/**
 * AI-policy change alert (prompt 67 C.7, C.9): one message for one or more
 * changes, or the weekly digest. Company, field, before and after, source,
 * dates and the editor's note, which stays in its source language. No
 * tracking pixel and no per-recipient link beyond the signed unsubscribe.
 */
export function renderPolicyChangeEmail(input: {
  locale: Locale;
  kind: "each" | "weekly";
  items: PolicyChangeEmailItem[];
  changesUrl: string;
  settingsUrl: string;
  unsubscribeUrl: string;
}): RenderedEmail {
  const catalog = catalogs[input.locale];
  const t = createTranslator({
    locale: input.locale,
    messages: { policy: catalog.prepkit.notifications.email.policy },
    namespace: "policy",
  });
  const changesT = createTranslator({
    locale: input.locale,
    messages: { companyChanges: catalog.prepkit.companyChanges },
    namespace: "companyChanges",
  });
  const fields = createTranslator({
    locale: input.locale,
    messages: { fields: catalog.prepkit.companyChanges.fields },
    namespace: "fields",
  });
  const companies = createTranslator({
    locale: input.locale,
    messages: { companies: catalog.prepkit.companies },
    namespace: "companies",
  });
  const dateFormat = new Intl.DateTimeFormat(localeConfigs[input.locale].tag, {
    dateStyle: "long",
    timeZone: "UTC",
  });
  const date = (value: string | null) =>
    value
      ? dateFormat.format(
          new Date(value.length === 10 ? `${value}T00:00:00Z` : value),
        )
      : t("none");
  const value = (item: PolicyChangeEmailItem, raw: string | null) => {
    if (raw === null) return t("none");
    if (item.field === "allowsAI")
      return companies(`allowsAI.${raw}` as never) as string;
    if (item.field === "verificationStatus")
      return companies(`verificationStatus.${raw}` as never) as string;
    if (item.field === "sourcePublishedAt") return date(raw);
    return raw;
  };
  const count = input.items.length;
  // The subject counts companies: one company's several fields read as one change notice.
  const companyCount = new Set(input.items.map((item) => item.company)).size;
  const subject =
    input.kind === "weekly"
      ? t("weeklySubject", { count })
      : t("subject", {
          count: companyCount,
          company: input.items[0]?.company ?? "",
        });
  const intro = input.kind === "weekly" ? t("weeklyIntro") : t("intro");
  const html: string[] = [
    `<h1>${escapeHtml(subject)}</h1>`,
    `<p>${escapeHtml(intro)}</p>`,
  ];
  const text: string[] = [subject, "", intro, ""];
  for (const item of input.items) {
    const field = fields(item.field as never) as string;
    // The localized "company: field" form, with the name isolated for RTL.
    const heading = changesT("feed.entryTitle", {
      company: `\u2068${item.company}\u2069`,
      field,
    });
    const before = value(item, item.oldValue);
    const after = value(item, item.newValue);
    const historyUrl = absoluteSiteUrl(
      `/${input.locale}${item.companyUrlPath}` as `/${string}`,
    );
    html.push(
      `<h2 style="font-size:16px;margin:16px 0 8px">${escapeHtml(heading)}</h2>`,
      `<table role="presentation"><tr><th>${escapeHtml(t("before"))}</th><td dir="auto">${escapeHtml(before)}</td></tr><tr><th>${escapeHtml(t("after"))}</th><td dir="auto">${escapeHtml(after)}</td></tr><tr><th>${escapeHtml(t("sourceDate"))}</th><td>${escapeHtml(date(item.sourceDate))}</td></tr><tr><th>${escapeHtml(t("published"))}</th><td>${escapeHtml(date(item.publishedAt))}</td></tr></table>`,
      ...(item.note
        ? [
            `<p><strong>${escapeHtml(t("note"))}</strong> <span lang="${escapeHtml(item.noteLocale)}" dir="auto">${escapeHtml(item.note)}</span></p>`,
          ]
        : []),
      ...(item.sourceUrl
        ? [
            `<p><a href="${escapeHtml(item.sourceUrl)}">${escapeHtml(t("source"))}</a> · <a href="${escapeHtml(historyUrl)}">${escapeHtml(t("history"))}</a></p>`,
          ]
        : [
            `<p><a href="${escapeHtml(historyUrl)}">${escapeHtml(t("history"))}</a></p>`,
          ]),
    );
    text.push(
      heading,
      `${t("before")}: ${before}`,
      `${t("after")}: ${after}`,
      `${t("sourceDate")}: ${date(item.sourceDate)}`,
      `${t("published")}: ${date(item.publishedAt)}`,
      ...(item.note ? [`${t("note")} ${item.note}`] : []),
      ...(item.sourceUrl ? [`${t("source")}: ${item.sourceUrl}`] : []),
      `${t("history")}: ${historyUrl}`,
      "",
    );
  }
  html.push(
    `<p>${escapeHtml(t("confirm"))}</p>`,
    `<p><a class="button" href="${escapeHtml(input.changesUrl)}">${escapeHtml(t("cta"))}</a></p>`,
    `<p class="muted">${escapeHtml(input.kind === "weekly" ? t("whyWeekly") : t("why"))} <a href="${escapeHtml(input.settingsUrl)}">${escapeHtml(t("settings"))}</a> · <a href="${escapeHtml(input.unsubscribeUrl)}">${escapeHtml(t("unsubscribe"))}</a></p>`,
  );
  text.push(
    t("confirm"),
    "",
    `${t("cta")}: ${input.changesUrl}`,
    "",
    input.kind === "weekly" ? t("whyWeekly") : t("why"),
    `${t("settings")}: ${input.settingsUrl}`,
    `${t("unsubscribe")}: ${input.unsubscribeUrl}`,
  );
  const layout = {
    locale: input.locale,
    preheader: intro,
    companyName: "PrepKit",
    footerText: t("footer"),
    bodyHtml: html.join("\n"),
    bodyText: text.join("\n"),
  };
  return { subject, html: wrapHtml(layout), text: wrapText(layout) };
}
