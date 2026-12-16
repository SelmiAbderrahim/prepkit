import { getTranslations } from "next-intl/server";

import { type Locale, localeConfigs } from "@/lib/i18n/config";
import type { PublicCompanyChange } from "@/server/prepkit/company-changes";

/** First-strong isolate: a URL or a name keeps its own direction in RTL. */
const isolate = (value: string) => `\u2068${value}\u2069`;

/**
 * One company's published AI-policy change history (prompt 67 C.5), in the
 * server HTML. Field names and values are localized; the editor's note stays
 * in its source language with `lang` and the source-language notice.
 */
export async function CompanyChangeHistory({
  locale,
  changes,
  showCompany = false,
  open = false,
}: {
  locale: Locale;
  changes: PublicCompanyChange[];
  /** The site-wide list names the company on each entry. */
  showCompany?: boolean;
  open?: boolean;
}) {
  if (!changes.length) return null;
  const t = await getTranslations({
    locale,
    namespace: "prepkit.companyChanges",
  });
  const companies = await getTranslations({
    locale,
    namespace: "prepkit.companies",
  });
  const dateFormat = new Intl.DateTimeFormat(localeConfigs[locale].tag, {
    dateStyle: "medium",
    timeZone: "UTC",
  });
  const date = (value: string | null) =>
    value
      ? dateFormat.format(
          new Date(value.length === 10 ? `${value}T00:00:00Z` : value),
        )
      : t("none");
  const value = (change: PublicCompanyChange, raw: string | null) => {
    if (raw === null) return t("none");
    if (change.field === "allowsAI")
      return companies(`allowsAI.${raw}` as never) as string;
    if (change.field === "verificationStatus")
      return companies(`verificationStatus.${raw}` as never) as string;
    if (change.field === "sourcePublishedAt") return date(raw);
    return raw;
  };
  const list = (
    <ol className="space-y-3" data-company-history-list>
      {changes.map((change) => (
        <li
          key={change.id}
          id={`change-${change.id}`}
          className="space-y-1 border-s-2 border-pk-line ps-3 text-sm"
          data-company-change={change.field}
        >
          <p className="font-medium">
            {showCompany ? (
              <>
                <bdi>{change.companyName}</bdi>
                {": "}
              </>
            ) : null}
            {t(`fields.${change.field}`)}
            {change.minor ? (
              <span className="ms-2 rounded-pk border border-pk-line px-1.5 text-xs text-pk-ink-muted">
                {t("minor")}
              </span>
            ) : null}
          </p>
          <p>
            {t("beforeAfter", {
              before: isolate(value(change, change.oldValue)),
              after: isolate(value(change, change.newValue)),
            })}
          </p>
          <p className="text-pk-ink-muted">
            {t("dates", {
              published: date(change.publishedAt),
              source: date(change.sourceDate),
            })}
            {change.sourceUrl ? (
              <>
                {" · "}
                <a
                  href={change.sourceUrl}
                  rel="noopener noreferrer nofollow"
                  className="inline-flex min-h-11 items-center underline underline-offset-4"
                >
                  {t("source")}
                </a>
              </>
            ) : null}
          </p>
          {change.note ? (
            <p>
              <span className="font-medium">{t("note")} </span>
              <span lang={change.noteLocale} dir="auto">
                {change.note}
              </span>
              {change.noteLocale !== locale ? (
                <span className="block text-xs text-pk-ink-muted">
                  {t("noteLanguage", {
                    language: isolate(
                      localeConfigs[change.noteLocale as Locale]?.name ??
                        change.noteLocale,
                    ),
                  })}
                </span>
              ) : null}
            </p>
          ) : null}
        </li>
      ))}
    </ol>
  );
  if (showCompany) return list;
  return (
    <details className="text-sm" data-company-history open={open}>
      <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium">
        {t("summary", { count: changes.length })}
      </summary>
      {list}
    </details>
  );
}
