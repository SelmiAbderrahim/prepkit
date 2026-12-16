import { createTranslator } from "next-intl";

import ar from "@/../messages/ar.json";
import de from "@/../messages/de.json";
import en from "@/../messages/en.json";
import es from "@/../messages/es.json";
import fr from "@/../messages/fr.json";
import ja from "@/../messages/ja.json";
import ru from "@/../messages/ru.json";
import zh from "@/../messages/zh.json";

import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { isFeatureOn } from "@/lib/prepkit/features";
import { PREPKIT_PATHS } from "@/lib/prepkit/navigation";
import { absoluteSiteUrl } from "@/lib/seo/site";
import { db } from "@/server/db/client";
import { recentCompanyChanges } from "@/server/prepkit/company-changes";

/**
 * Prompt 67 C.5: an Atom feed of published AI-policy changes, free and
 * public. Entries carry facts only (company, field, before, after, dates,
 * source); the editor's note keeps its source language.
 */
export const revalidate = 300;
const catalogs = { en, es, fr, de, ar, ru, zh, ja } as const;

const xml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ locale: string }> },
) {
  const locale = parseLocale((await params).locale);
  if (!isFeatureOn("changeAlerts"))
    return new Response("Not found", { status: 404 });
  const messages = catalogs[locale];
  const t = createTranslator({
    locale,
    messages: { companyChanges: messages.prepkit.companyChanges },
    namespace: "companyChanges",
  });
  const changes = await recentCompanyChanges(db, 50);
  const page = absoluteSiteUrl(
    prefixLocale(
      `${PREPKIT_PATHS.companyPolicies}/changes`,
      locale,
    ) as `/${string}`,
  );
  const self = `${page}/feed.xml`;
  const updated = changes[0]?.publishedAt ?? new Date(0).toISOString();
  const entries = changes
    .map((change) => {
      const title = t("feed.entryTitle", {
        company: change.companyName,
        field: t(`fields.${change.field}` as never),
      });
      const summary = t("feed.entrySummary", {
        before: change.oldValue ?? t("none"),
        after: change.newValue ?? t("none"),
      });
      return `  <entry>
    <id>urn:prepkit:company-change:${change.id}</id>
    <title>${xml(title)}</title>
    <updated>${change.publishedAt}</updated>
    <link rel="alternate" href="${xml(`${page}#change-${change.id}`)}"/>
    ${change.sourceUrl ? `<link rel="related" href="${xml(change.sourceUrl)}"/>` : ""}
    <summary>${xml(summary)}</summary>
    ${change.note ? `<content type="text" xml:lang="${xml(change.noteLocale)}">${xml(change.note)}</content>` : ""}
  </entry>`;
    })
    .join("\n");
  const body = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${locale}">
  <id>${xml(self)}</id>
  <title>${xml(t("feed.title"))}</title>
  <updated>${updated}</updated>
  <link rel="self" href="${xml(self)}"/>
  <link rel="alternate" href="${xml(page)}"/>
${entries}
</feed>
`;
  return new Response(body, {
    headers: {
      "content-type": "application/atom+xml; charset=utf-8",
      "cache-control": "public, max-age=300",
    },
  });
}
