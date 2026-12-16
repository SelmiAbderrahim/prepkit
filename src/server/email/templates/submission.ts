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

type Decision = "approved" | "rejected" | "needs_changes";
type SubmissionEmailStrings = {
  footer: string;
  verify: {
    subject: string;
    preheader: string;
    heading: string;
    body: string;
    codeLabel: string;
    expires: string;
    ignore: string;
  };
  approved: {
    subject: string;
    preheader: string;
    heading: string;
    body: string;
  };
  rejected: {
    subject: string;
    preheader: string;
    heading: string;
    body: string;
  };
  needsChanges: {
    subject: string;
    preheader: string;
    heading: string;
    body: string;
  };
  notesLabel: string;
};

const catalogs = { en, es, fr, de, ar, ru, zh, ja } as const;

function submissionStrings(locale: Locale): SubmissionEmailStrings {
  return catalogs[locale].prepkit.submissions.emails as SubmissionEmailStrings;
}

function envelope(
  locale: Locale,
  strings: {
    subject: string;
    preheader: string;
    heading: string;
    body: string;
  },
  details: string[],
): RenderedEmail {
  const common = submissionStrings(locale);
  const bodyHtml = [
    `<h1>${escapeHtml(strings.heading)}</h1>`,
    `<p>${escapeHtml(strings.body)}</p>`,
    ...details.map((detail) => `<p>${escapeHtml(detail)}</p>`),
  ].join("\n");
  const bodyText = [strings.heading, "", strings.body, "", ...details].join(
    "\n",
  );
  const layout = {
    locale,
    preheader: strings.preheader,
    bodyHtml,
    bodyText,
    companyName: "PrepKit",
    footerText: common.footer,
  };
  return {
    subject: strings.subject,
    html: wrapHtml(layout),
    text: wrapText(layout),
  };
}

export function renderSubmissionVerification(input: {
  locale: Locale;
  title: string;
  verificationCode: string;
}): RenderedEmail {
  const strings = submissionStrings(input.locale);
  return envelope(input.locale, strings.verify, [
    input.title,
    `${strings.verify.codeLabel}: ${input.verificationCode}`,
    strings.verify.expires,
    strings.verify.ignore,
  ]);
}

export function renderSubmissionDecision(input: {
  locale: Locale;
  title: string;
  decision: Decision;
  notes: string | null;
}): RenderedEmail {
  const strings = submissionStrings(input.locale);
  const selected =
    input.decision === "approved"
      ? strings.approved
      : input.decision === "rejected"
        ? strings.rejected
        : strings.needsChanges;
  return envelope(input.locale, selected, [
    input.title,
    ...(input.notes ? [`${strings.notesLabel}: ${input.notes}`] : []),
  ]);
}
