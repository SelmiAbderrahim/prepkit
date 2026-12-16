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
import type { Locale } from "@/lib/i18n/config";
import { DRILL_MINUTES } from "@/lib/prepkit/drills";

import { type RenderedEmail, escapeHtml, wrapHtml, wrapText } from "./layout";

const catalogs = { en, es, fr, de, ar, ru, zh, ja } as const;

/**
 * First report (prompt 67 M.5): the weakest skill of the member's first
 * report and a link to the first drill. A skill name and a score only:
 * never a question, an answer or a quote. No tracking pixel and no
 * per-recipient link identifier beyond the signed unsubscribe token (the
 * drill link is the same fixed path for everyone).
 */
export function renderFirstReport(input: {
  locale: Locale;
  dimension: string;
  score: number;
  drillUrl: string;
  settingsUrl: string;
  unsubscribeUrl: string;
}): RenderedEmail {
  const catalog = catalogs[input.locale];
  const t = createTranslator({
    locale: input.locale,
    messages: { first: catalog.prepkit.notifications.email.firstReport },
    namespace: "first",
  });
  const label = createTranslator({
    locale: input.locale,
    messages: { rubric: catalog.prepkit.interview.rubric },
    namespace: "rubric",
  });
  const skill = label(input.dimension as Parameters<typeof label>[0]);
  const subject = t("subject", { skill });
  const body = t("body", { skill, score: input.score });
  const layout = {
    locale: input.locale,
    preheader: body,
    companyName: "PrepKit",
    footerText: t("footer"),
    bodyHtml: [
      `<h1>${escapeHtml(subject)}</h1>`,
      `<p>${escapeHtml(body)}</p>`,
      `<p>${escapeHtml(t("drill", { minutes: DRILL_MINUTES }))}</p>`,
      `<p><a class="button" href="${escapeHtml(input.drillUrl)}">${escapeHtml(t("cta"))}</a></p>`,
      `<p class="muted">${escapeHtml(t("practiceOnly"))}</p>`,
      `<p class="muted">${escapeHtml(t("why"))} <a href="${escapeHtml(input.settingsUrl)}">${escapeHtml(t("settings"))}</a> · <a href="${escapeHtml(input.unsubscribeUrl)}">${escapeHtml(t("unsubscribe"))}</a></p>`,
    ].join("\n"),
    bodyText: [
      subject,
      "",
      body,
      t("drill", { minutes: DRILL_MINUTES }),
      "",
      `${t("cta")}: ${input.drillUrl}`,
      "",
      t("practiceOnly"),
      t("why"),
      `${t("settings")}: ${input.settingsUrl}`,
      `${t("unsubscribe")}: ${input.unsubscribeUrl}`,
    ].join("\n"),
  };
  return { subject, html: wrapHtml(layout), text: wrapText(layout) };
}
