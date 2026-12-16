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
 * Drill reminder (prompt 67 W.7). It carries a count and dimension names
 * only: never a question, an answer, a quote or a score. No tracking pixel
 * and no per-recipient link identifier beyond the signed unsubscribe token.
 */
export function renderDrillReminder(input: {
  locale: Locale;
  due: number;
  dimensions: string[];
  drillsUrl: string;
  settingsUrl: string;
  unsubscribeUrl: string;
}): RenderedEmail {
  const catalog = catalogs[input.locale];
  const t = createTranslator({
    locale: input.locale,
    messages: { drill: catalog.prepkit.notifications.email.drill },
    namespace: "drill",
  });
  const label = createTranslator({
    locale: input.locale,
    messages: { rubric: catalog.prepkit.interview.rubric },
    namespace: "rubric",
  });
  const names = new Intl.ListFormat(input.locale, {
    style: "long",
    type: "conjunction",
  }).format(
    input.dimensions.map((key) => label(key as Parameters<typeof label>[0])),
  );
  const subject = t("subject", { count: input.due });
  const body = `${t("body", { count: input.due })} ${t("minutes", {
    minutes: input.due * DRILL_MINUTES,
  })}`;
  const skills = t("skills", { skills: names });
  const layout = {
    locale: input.locale,
    preheader: body,
    companyName: "PrepKit",
    footerText: t("footer"),
    bodyHtml: [
      `<h1>${escapeHtml(subject)}</h1>`,
      `<p>${escapeHtml(body)}</p>`,
      `<p>${escapeHtml(skills)}</p>`,
      `<p><a class="button" href="${escapeHtml(input.drillsUrl)}">${escapeHtml(t("cta"))}</a></p>`,
      `<p class="muted">${escapeHtml(t("why"))} <a href="${escapeHtml(input.settingsUrl)}">${escapeHtml(t("settings"))}</a> · <a href="${escapeHtml(input.unsubscribeUrl)}">${escapeHtml(t("unsubscribe"))}</a></p>`,
    ].join("\n"),
    bodyText: [
      subject,
      "",
      body,
      skills,
      "",
      `${t("cta")}: ${input.drillsUrl}`,
      "",
      t("why"),
      `${t("settings")}: ${input.settingsUrl}`,
      `${t("unsubscribe")}: ${input.unsubscribeUrl}`,
    ].join("\n"),
  };
  return { subject, html: wrapHtml(layout), text: wrapText(layout) };
}
