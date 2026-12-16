import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { CompanyChangeHistory } from "@/components/prepkit/company-changes/change-history";
import { GuestSyncOffer } from "@/components/prepkit/detail/guest-sync-offer";
import { LazyFavoriteToggle } from "@/components/prepkit/detail/lazy-favorite-toggle";
import { MemberActionsBoundary } from "@/components/prepkit/detail/member-boundary";
import { companyAnchor } from "@/components/prepkit/member/shared";
import { AiPolicyNotice } from "@/components/prepkit/notices";
import { StatePanel } from "@/components/prepkit/state-panel";
import { JsonLd } from "@/components/seo/json-ld";
import { type Locale, parseLocale, prefixLocale } from "@/lib/i18n/config";
import { ALLOWS_AI_VALUES } from "@/lib/prepkit/companies";
import { directoryPath } from "@/lib/prepkit/directory-pages";
import { isFeatureOn } from "@/lib/prepkit/features";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { PREPKIT_PATHS } from "@/lib/prepkit/navigation";
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";
import { cn } from "@/lib/utils";
import { db } from "@/server/db/client";
import {
  type PublicCompanyChange,
  companyChangeHistory,
} from "@/server/prepkit/company-changes";
import { companiesByPolicy } from "@/server/prepkit/company-questions";
import { directoryIndex } from "@/server/prepkit/directory-pages";
import { hasApprovedScenario } from "@/server/prepkit/scenarios";

/**
 * Prompt 61 P4.2: approved companies by their dated, sourced AI-use policy.
 * The state shown is the one the company page shows: a stale or unverified
 * policy is "unknown", never a guess. Filtered views are `noindex`.
 */
export const revalidate = 60;

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};
type Policy = (typeof ALLOWS_AI_VALUES)[number];

function readPolicy(value: string | string[] | undefined): Policy | null {
  const first = Array.isArray(value) ? value[0] : value;
  return (ALLOWS_AI_VALUES as readonly string[]).includes(first ?? "")
    ? (first as Policy)
    : null;
}

async function load() {
  try {
    const [companies, pages, history, rounds] = await Promise.all([
      companiesByPolicy(db, undefined, "", 500),
      directoryIndex(),
      // Prompt 67 C.5: published change history, while change alerts are on.
      isFeatureOn("changeAlerts")
        ? companyChangeHistory(db).catch(() => new Map())
        : Promise.resolve(new Map()),
      // Prompt 67 R.11: practice links only while a scenario is approved.
      isFeatureOn("aiRounds")
        ? hasApprovedScenario(db).catch(() => false)
        : Promise.resolve(false),
    ]);
    const pageByCompany = new Map<string, string>();
    for (const page of pages)
      if (page.family === "company" && page.company)
        pageByCompany.set(page.company.id, directoryPath("company", page.slug));
    return {
      kind: "ok" as const,
      rounds,
      items: companies.map((company) => ({
        company,
        shown: (company.policyStale ||
        company.verificationStatus === "unverified"
          ? "unknown"
          : company.allowsAI) as Policy,
        path: pageByCompany.get(company.id) ?? null,
        changes: (history.get(company.id) ?? []) as PublicCompanyChange[],
      })),
    };
  } catch {
    return { kind: "error" as const };
  }
}

export async function generateMetadata({
  params,
  searchParams,
}: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.companies" });
  const policy = readPolicy((await searchParams).policy);
  const result = await load();
  return prepkitMetadata({
    locale,
    path: PREPKIT_PATHS.companyPolicies,
    title: t("policyIndex.metaTitle"),
    description: t("policyIndex.metaDescription"),
    visibility:
      !policy && result.kind === "ok" && result.items.length
        ? "public"
        : "utility",
  });
}

export default async function CompanyPoliciesPage({
  params,
  searchParams,
}: Props) {
  const locale: Locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.companies" });
  const changesT = await getTranslations({
    locale,
    namespace: "prepkit.companyChanges",
  });
  const roundsT = await getTranslations({
    locale,
    namespace: "prepkit.rounds.entry",
  });
  const policy = readPolicy((await searchParams).policy);
  const result = await load();
  const base = prefixLocale(PREPKIT_PATHS.companyPolicies, locale);
  const counts = new Map<Policy, number>();
  if (result.kind === "ok")
    for (const item of result.items)
      counts.set(item.shown, (counts.get(item.shown) ?? 0) + 1);
  const reviewedCount =
    result.kind === "ok"
      ? result.items.length - (counts.get("unknown") ?? 0)
      : 0;
  const visible =
    result.kind === "ok"
      ? result.items.filter((item) =>
          policy ? item.shown === policy : item.shown !== "unknown",
        )
      : [];
  const filterClass =
    "inline-flex min-h-11 items-center rounded-pk border px-3 text-sm";
  return (
    // Prompt 70 P1-2: this page's leaves read `prepkit.detail.actions` only.
    <MemberActionsBoundary locale={locale} sections={["actions"]}>
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-pk-content flex-1 space-y-6 px-4 py-8 outline-none sm:px-6"
      >
        <JsonLd
          data={breadcrumbJsonLd([
            { name: "PrepKit", url: prefixLocale("/", locale) },
            {
              name: t("policyIndex.heading"),
              url: prefixLocale(PREPKIT_PATHS.companyPolicies, locale),
            },
          ])}
        />
        <header className="max-w-pk-prose space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight text-pk-ink">
            {t("policyIndex.heading")}
          </h1>
          <p className="text-pk-ink-muted">{t("policyIndex.intro")}</p>
          {isFeatureOn("changeAlerts") ? (
            <p className="text-sm">
              <a
                href={prefixLocale(
                  `${PREPKIT_PATHS.companyPolicies}/changes`,
                  locale,
                )}
                className="inline-flex min-h-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
              >
                {changesT("link")}
              </a>
            </p>
          ) : null}
        </header>
        {/* Companies saved here before sign-in merge here. */}
        <GuestSyncOffer />
        {result.kind === "error" ? (
          <StatePanel
            kind="error"
            title={t("policyIndex.errorTitle")}
            body={t("policyIndex.errorBody")}
          />
        ) : result.items.length === 0 ? (
          <StatePanel kind="empty" title={t("policyIndex.empty")} />
        ) : (
          <>
            <nav aria-label={t("policyIndex.filterLabel")}>
              <ul className="flex flex-wrap gap-2">
                {[null, ...ALLOWS_AI_VALUES].map((value) => (
                  <li key={value ?? "all"}>
                    <a
                      rel="nofollow"
                      href={value ? `${base}?policy=${value}` : base}
                      aria-current={value === policy ? "page" : undefined}
                      className={cn(
                        filterClass,
                        value === policy
                          ? "border-pk-accent bg-pk-accent-soft font-medium text-pk-accent-text"
                          : "border-pk-line text-pk-ink",
                      )}
                    >
                      {value ? t(`allowsAI.${value}`) : t("policyIndex.all")}{" "}
                      <span className="ms-1 tabular-nums text-pk-ink-muted">
                        {new Intl.NumberFormat(locale).format(
                          value ? (counts.get(value) ?? 0) : reviewedCount,
                        )}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
            {visible.length === 0 ? (
              <StatePanel kind="empty" title={t("policyIndex.emptyFiltered")} />
            ) : (
              <ul className="grid gap-4 md:grid-cols-2">
                {visible.map(({ company, shown, path, changes }) => (
                  <li
                    key={company.id}
                    id={companyAnchor(company.slug)}
                    className="flex min-w-0 scroll-mt-20 flex-col gap-3 rounded-pk-lg border border-pk-line bg-pk-surface p-4"
                    data-company-policy
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="text-base font-semibold text-pk-ink">
                        {path ? (
                          <a
                            href={`/${locale}${path}`}
                            className="inline-flex min-h-11 items-center underline-offset-4 hover:underline"
                          >
                            <bdi>{company.name}</bdi>
                          </a>
                        ) : (
                          <bdi>{company.name}</bdi>
                        )}
                      </h2>
                      <LazyFavoriteToggle
                        locale={locale}
                        targetType="company"
                        targetId={company.id}
                        title={company.name}
                      />
                    </div>
                    <AiPolicyNotice
                      locale={locale}
                      status={shown}
                      verification={company.verificationStatus}
                      sourceUrl={company.policySourceUrl}
                      sourceDate={company.sourcePublishedAt.toISOString()}
                      lastChecked={company.verifiedAt.toISOString()}
                      stale={company.policyStale}
                    />
                    <CompanyChangeHistory locale={locale} changes={changes} />
                    {result.rounds &&
                    (shown === "yes" || shown === "some_rounds") ? (
                      <a
                        href={prefixLocale("/ai-rounds", locale)}
                        className="inline-flex min-h-11 items-center text-sm font-medium text-pk-accent-text underline underline-offset-4"
                        data-practice-round-link
                      >
                        {roundsT("practiceLink")}
                      </a>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </main>
    </MemberActionsBoundary>
  );
}
