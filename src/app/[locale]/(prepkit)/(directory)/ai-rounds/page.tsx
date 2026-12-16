import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";

import { StatePanel } from "@/components/prepkit/state-panel";
import { JsonLd } from "@/components/seo/json-ld";
import { type Locale, parseLocale, prefixLocale } from "@/lib/i18n/config";
import { isFeatureOn } from "@/lib/prepkit/features";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { SCENARIO_MODES } from "@/lib/prepkit/scenarios";
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";
import { db } from "@/server/db/client";
import { scenarioLibrary } from "@/server/prepkit/scenarios";

/**
 * Prompt 67 R.10: the public library of AI-allowed round scenarios, with
 * real titles, languages and difficulty. Indexable only once an approved
 * scenario exists. No company format is claimed here; the standing notice
 * asks members to confirm the rules with their recruiter.
 */
export const revalidate = 300;
const PATH = "/ai-rounds";
type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function load(locale: Locale) {
  return scenarioLibrary(db, locale).catch(() => null);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.rounds.library",
  });
  const items = isFeatureOn("aiRounds") ? await load(locale) : null;
  return prepkitMetadata({
    locale,
    path: PATH,
    title: t("metaTitle"),
    description: t("metaDescription"),
    visibility: items?.length ? "public" : "utility",
  });
}

export default async function RoundLibraryPage({
  params,
  searchParams,
}: Props) {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  if (!isFeatureOn("aiRounds")) notFound();
  const t = await getTranslations({
    locale,
    namespace: "prepkit.rounds.library",
  });
  const languages = await getTranslations({
    locale,
    namespace: "prepkit.registries.languages",
  });
  const levels = await getTranslations({
    locale,
    namespace: "prepkit.registries.difficultyLevels",
  });
  const raw = (await searchParams).mode;
  const mode = SCENARIO_MODES.find((item) => item === raw) ?? null;
  const all = await load(locale);
  const items = all?.filter((item) => !mode || item.mode === mode) ?? null;
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-pk-content flex-1 space-y-6 px-4 py-8 outline-none sm:px-6"
    >
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "PrepKit", url: prefixLocale("/", locale) },
          { name: t("heading"), url: prefixLocale(PATH, locale) },
        ])}
      />
      <header className="max-w-pk-prose space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight text-pk-ink">
          {t("heading")}
        </h1>
        <p className="text-pk-ink-muted">{t("intro")}</p>
        <p
          role="note"
          className="rounded-pk border border-pk-line bg-pk-sunken p-3 text-sm"
          data-recruiter-notice
        >
          {t("recruiterNotice")}
        </p>
      </header>
      <nav aria-label={t("filterLabel")} className="flex flex-wrap gap-2">
        {[null, ...SCENARIO_MODES].map((value) => (
          <Link
            key={value ?? "all"}
            href={prefixLocale(value ? `${PATH}?mode=${value}` : PATH, locale)}
            aria-current={value === mode ? "page" : undefined}
            className="inline-flex min-h-11 items-center rounded-pk border border-pk-line px-3 text-sm aria-[current=page]:border-pk-accent aria-[current=page]:bg-pk-accent-soft"
          >
            {value ? t(`modes.${value}`) : t("all")}
          </Link>
        ))}
      </nav>
      {items === null ? (
        <StatePanel kind="error" title={t("errorTitle")} />
      ) : items.length === 0 ? (
        <StatePanel
          kind="empty"
          title={t("emptyTitle")}
          body={t("emptyBody")}
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2" data-round-library>
          {items.map((item) => (
            <li
              key={item.slug}
              className="flex flex-col gap-2 rounded-pk-lg border border-pk-line bg-pk-surface p-4"
            >
              <h2 className="font-semibold">
                <Link
                  href={prefixLocale(`/member/ai-rounds/${item.slug}`, locale)}
                  className="inline-flex min-h-11 items-center underline-offset-4 hover:underline"
                >
                  {item.title}
                </Link>
              </h2>
              <p className="text-sm text-pk-ink-muted">
                {new Intl.ListFormat(locale, {
                  style: "short",
                  type: "unit",
                }).format([
                  t(`modes.${item.mode}`),
                  languages.has(item.language as never)
                    ? languages(item.language as never)
                    : item.language,
                  levels(item.difficulty as never),
                ])}
              </p>
              <p className="text-sm">
                {t("defects", { count: item.defectCount })}
              </p>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
