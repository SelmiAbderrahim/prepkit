import { Breadcrumb } from "@/components/prepkit/breadcrumb";
import { ExternalAnchor } from "@/components/prepkit/external-link";
import { JsonLd } from "@/components/seo/json-ld";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import {
  LEGAL_EFFECTIVE_DATE,
  LEGAL_VERSION,
  type LegalSlug,
  legalContentUpdatedAt,
  legalPath,
  legalSlugs,
} from "@/lib/prepkit/legal";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { type OperatorConfig, operatorConfig } from "@/lib/prepkit/operator";
import {
  countryDisplayName,
  formatShareCapital,
} from "@/lib/prepkit/operator-format";
import {
  LICENSE_REGISTRY,
  SOURCE_REPOSITORY_REGISTRY,
} from "@/lib/prepkit/registries";
import {
  breadcrumbJsonLd,
  legalOrganizationJsonLd,
  webPageJsonLd,
} from "@/lib/seo/jsonld";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { LegalLinks } from "./links";
import { LegalReportForm } from "./report-form";

type Section = { heading: string; body: string };

/**
 * Prompt 71 P2.3: each legal-notice section says its fact is "listed below",
 * so it renders only when that fact is set (prompt 70 P0-1: no page promises
 * a detail it does not show).
 */
const LEGAL_NOTICE_SECTION_FACTS = [
  "entity",
  "hostingProvider",
  "law",
] as const;

function legalNoticeSectionHidden(
  slug: string | undefined,
  index: number,
  operator: ReturnType<typeof operatorConfig>,
): boolean {
  if (slug !== "legal-notice") return false;
  const fact = LEGAL_NOTICE_SECTION_FACTS[index];
  return !fact || !operator[fact];
}

export type LegalProps = { params: Promise<{ locale: string }> };
export async function legalMetadata(
  locale: string,
  slug?: LegalSlug,
): Promise<Metadata> {
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.legal" });
  const path = slug ? legalPath(slug) : "/legal";
  const title = slug ? t(`pages.${slug}.title`) : t("ui.title");
  const description = slug
    ? t(`pages.${slug}.metaDescription`)
    : t("ui.metaDescription");
  return prepkitMetadata({
    locale: parseLocale(locale),
    path,
    title,
    description,
    visibility: "public",
  });
}

export async function LegalPage({
  locale: raw,
  slug,
  query = {},
}: {
  locale: string;
  slug?: LegalSlug;
  query?: Record<string, string | string[] | undefined>;
}) {
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.legal" });
  const path = slug ? legalPath(slug) : "/legal";
  const title = slug ? t(`pages.${slug}.title`) : t("ui.title");
  const description = slug ? t(`pages.${slug}.description`) : t("ui.intro");
  const crumbs = [
    { name: "PrepKit", url: prefixLocale("/", locale) },
    ...(slug
      ? [{ name: t("ui.title"), url: prefixLocale("/legal", locale) }]
      : []),
    { name: title, url: prefixLocale(path, locale) },
  ];
  const sections = slug ? (t.raw(`pages.${slug}.sections`) as Section[]) : [];
  // Prompt 62 P0-2: operator facts come from one typed config. A missing
  // fact is left out; public pages never announce that it is unconfirmed.
  const operator = operatorConfig();
  const fields = {
    entity: operator.entity,
    address: operator.address,
    law: operator.law,
    privacyEmail: operator.privacyEmail,
    securityEmail: operator.securityEmail,
    supportEmail: operator.supportEmail,
    dmca: operator.dmca,
  };
  const contactRows = Object.entries(fields).filter(
    (entry): entry is [keyof typeof fields, string] => Boolean(entry[1]),
  );
  // Prompt 70 P0-1/P0-2: a sentence about operator facts renders only when
  // the fact it names is set. Otherwise a neutral line points to the support
  // address, and only when that address itself is set.
  const operatorNotice = legalOperatorNotice(slug, operator, t);
  // Prompt 71 P2.3: the legal notice's facts, each left out when unset.
  const capital = formatShareCapital(
    operator.shareCapital,
    operator.shareCapitalCurrency,
    locale,
  );
  const country = countryDisplayName(operator.country, locale);
  type NoticeRow = { key: string; label: string; value: ReactNode };
  const noticeCandidates: (NoticeRow | null | "")[] = [
    operator.entity && {
      key: "entity",
      label: t("ui.entity"),
      value: <bdi>{operator.entity}</bdi>,
    },
    operator.legalForm && {
      key: "legalForm",
      label: t("ui.legalForm"),
      // The operator supplies the form in its French legal wording.
      value: (
        <bdi lang="fr" dir="ltr">
          {operator.legalForm}
        </bdi>
      ),
    },
    capital && {
      key: "shareCapital",
      label: t("ui.shareCapital"),
      value: <bdi>{capital}</bdi>,
    },
    operator.registration && {
      key: "registration",
      label: t("ui.registration"),
      value: <bdi dir="ltr">{operator.registration}</bdi>,
    },
    country && { key: "country", label: t("ui.country"), value: country },
    operator.address && {
      key: "address",
      label: t("ui.registeredAddress"),
      value: <bdi dir="ltr">{operator.address}</bdi>,
    },
    operator.supportEmail && {
      key: "contactEmail",
      label: t("ui.contactEmail"),
      value: (
        <a
          className="underline"
          href={`mailto:${operator.supportEmail}`}
          dir="ltr"
        >
          {operator.supportEmail}
        </a>
      ),
    },
    operator.hostingProvider && {
      key: "hosting",
      label: t("ui.hosting"),
      value: <bdi>{operator.hostingProvider}</bdi>,
    },
    operator.hostingRegion && {
      key: "hostingRegion",
      label: t("ui.hostingRegion"),
      value: <bdi>{operator.hostingRegion}</bdi>,
    },
    operator.law && {
      key: "law",
      label: t("ui.law"),
      // The "Governing law" section above carries the consumer qualifier.
      value: <bdi>{operator.law}</bdi>,
    },
  ];
  const noticeRows = noticeCandidates.filter((row): row is NoticeRow =>
    Boolean(row),
  );
  const legalNoticeHref = prefixLocale(legalPath("legal-notice"), locale);
  // Prompt 71 P2.4: processors appear only when they are configured.
  const processorRows: [string, string | null, string | null][] = [
    [t("ui.hosting"), operator.hostingProvider, operator.hostingRegion],
    ["Resend", "Resend", null],
    ["Firecrawl", "Firecrawl", null],
  ];
  const tFounder = await getTranslations({
    locale,
    namespace: "prepkit.landing.founder",
  });
  const tLink = await getTranslations({
    locale,
    namespace: "prepkit.ui.externalLink",
  });
  const tCrumb = await getTranslations({
    locale,
    namespace: "prepkit.ui.breadcrumb",
  });
  return (
    <>
      <JsonLd data={breadcrumbJsonLd(crumbs)} />
      {slug === "legal-notice" && operator.entity ? (
        <JsonLd
          data={legalOrganizationJsonLd({
            legalName: operator.entity,
            address: operator.address,
            country: operator.country,
            email: operator.supportEmail,
            registration: operator.registration,
          })}
        />
      ) : null}
      <JsonLd
        data={{
          ...webPageJsonLd({
            name: title,
            description,
            path: prefixLocale(path, locale),
          }),
          isPartOf: { "@type": "WebSite", name: "PrepKit" },
          datePublished: LEGAL_EFFECTIVE_DATE,
          dateModified: legalContentUpdatedAt(slug),
        }}
      />
      <main
        id="main-content"
        tabIndex={-1}
        className="pk-root mx-auto w-full max-w-3xl scroll-mt-36 space-y-6 px-4 py-12 text-pk-ink"
        data-legal-page={slug ?? "index"}
      >
        <Breadcrumb label={tCrumb("label")} items={crumbs} />
        <h1 className="text-2xl font-semibold">{title}</h1>
        <p>{description}</p>
        <p className="text-sm">
          {t("ui.effective")}:{" "}
          <time dateTime={LEGAL_EFFECTIVE_DATE} dir="ltr">
            {LEGAL_EFFECTIVE_DATE}
          </time>{" "}
          · {t("ui.version")}: <bdi dir="ltr">{LEGAL_VERSION}</bdi>
        </p>
        {slug === "legal-notice" && operator.entity ? (
          <p data-legal-operator="defined-terms">
            {t.rich("ui.definedTerms", {
              entity: operator.entity,
              v: (chunks) => <bdi>{chunks}</bdi>,
            })}
          </p>
        ) : null}
        {sections.map((section, index) =>
          legalNoticeSectionHidden(slug, index, operator) ? null : (
            <section
              key={section.heading}
              aria-labelledby={`policy-section-${index}`}
              className="space-y-3"
            >
              <h2
                id={`policy-section-${index}`}
                className="text-lg font-semibold"
              >
                {section.heading}
              </h2>
              <p className="leading-relaxed">{section.body}</p>
              {operatorNotice?.index === index ? operatorNotice.node : null}
            </section>
          ),
        )}
        {!slug ? (
          <ul className="grid gap-2 sm:grid-cols-2">
            {legalSlugs.map((value) => (
              <li key={value}>
                <a
                  className="inline-flex min-h-11 min-w-11 items-center underline"
                  href={prefixLocale(legalPath(value), locale)}
                >
                  {t(`pages.${value}.title`)}
                </a>
              </li>
            ))}
          </ul>
        ) : null}
        {slug === "attribution" ? (
          <section className="space-y-4">
            <h2 className="text-lg font-semibold">{t("ui.sourceHeading")}</h2>
            {SOURCE_REPOSITORY_REGISTRY.map((source) => {
              const license = LICENSE_REGISTRY.find(
                (item) => item.id === source.licenseId,
              );
              return (
                <article
                  key={source.id}
                  data-source-id={source.id}
                  className="space-y-2 break-words rounded-pk border border-pk-line p-4"
                >
                  <h3 className="font-semibold">
                    <a
                      href={source.repositoryUrl}
                      rel="noopener noreferrer"
                      className="underline"
                      dir="auto"
                    >
                      {source.ownerName}
                    </a>
                  </h3>
                  <p>
                    {t("ui.license")}:{" "}
                    <a
                      href={license?.licenseUrl}
                      rel="license"
                      className="underline"
                    >
                      {license?.spdxId}
                    </a>
                  </p>
                  <p>
                    {t("ui.classification")}:{" "}
                    <bdi>{source.classification.replaceAll("_", "-")}</bdi>
                  </p>
                  <p className="text-sm">
                    {t("ui.commit")}:{" "}
                    <bdi>{source.lastVerifiedLicenseCommit}</bdi>
                  </p>
                  {source.classification === "LINK_ONLY" ||
                  source.classification === "UNVERIFIED_BLOCKED" ? (
                    <p>{t("ui.noReproduction")}</p>
                  ) : null}
                  {source.classification === "SHARE_ALIKE_SECTION" ? (
                    <p>{t("ui.shareAlike")}</p>
                  ) : null}
                </article>
              );
            })}
          </section>
        ) : null}
        {slug === "legal-notice" && noticeRows.length > 0 ? (
          <section
            aria-labelledby="pk-legal-notice-facts"
            className="space-y-3"
          >
            <h2 id="pk-legal-notice-facts" className="text-lg font-semibold">
              {t("ui.legalNoticeHeading")}
            </h2>
            <dl className="space-y-4" data-legal-operator="notice">
              {noticeRows.map((row) => (
                <div key={row.key} data-legal-fact={row.key}>
                  <dt className="font-semibold">{row.label}</dt>
                  <dd className="whitespace-pre-line break-words">
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}
        {slug === "contact" ||
        slug === "privacy" ||
        slug === "terms" ||
        slug === "takedown" ? (
          <p>
            <a
              className="inline-flex min-h-11 min-w-11 items-center underline"
              href={legalNoticeHref}
              data-legal-notice-link=""
            >
              {t("ui.legalNoticeLink")}
            </a>
          </p>
        ) : null}
        {slug === "contact" && contactRows.length > 0 ? (
          <h2 className="text-lg font-semibold">{t("ui.contactHeading")}</h2>
        ) : null}
        {slug === "contact" && contactRows.length > 0 ? (
          <dl className="space-y-4" data-legal-operator="contact">
            {contactRows.map(([key, value]) => (
              <div key={key}>
                <dt className="font-semibold">{t(`ui.${key}`)}</dt>
                <dd className="whitespace-pre-line break-words">
                  {key.endsWith("Email") ? (
                    <a className="underline" href={`mailto:${value}`} dir="ltr">
                      {value}
                    </a>
                  ) : key === "dmca" ? (
                    <a className="underline" href={value} dir="ltr">
                      {value}
                    </a>
                  ) : key === "law" ? (
                    <>
                      <bdi>{value}</bdi>
                      <span className="mt-1 block text-sm text-pk-ink-muted">
                        {t("ui.lawQualifier")}
                      </span>
                    </>
                  ) : (
                    <bdi>{value}</bdi>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
        {slug === "sub-processors" ? (
          <dl className="space-y-3" data-legal-processors="">
            {processorRows
              .filter(([, provider]) => Boolean(provider))
              .map(([name, provider, region]) => (
                <div key={name} data-processor={name}>
                  <dt className="font-semibold">{name}</dt>
                  <dd>
                    <bdi>{provider}</bdi>
                    {region ? (
                      <>
                        {" "}
                        · {t("ui.region")}: <bdi>{region}</bdi>
                      </>
                    ) : null}
                  </dd>
                </div>
              ))}
          </dl>
        ) : null}
        {slug === "security" && operator.securityEmail ? (
          <a
            className="inline-flex min-h-11 min-w-11 items-center underline"
            href={`mailto:${operator.securityEmail}`}
          >
            {t("ui.securityEmail")}
          </a>
        ) : null}
        {slug === "takedown" && operator.supportEmail ? (
          // Prompt 71 P2.4: notices go to the support address through this
          // page. There is no registered DMCA designated agent.
          <p data-legal-operator="takedown-route">
            {t.rich("ui.takedownRoute", {
              email: operator.supportEmail,
              link: (chunks) => (
                <a
                  className="underline"
                  href={`mailto:${operator.supportEmail}`}
                  dir="ltr"
                >
                  {chunks}
                </a>
              ),
            })}
          </p>
        ) : null}
        {slug === "about" ||
        slug === "open-source" ||
        slug === "attribution" ? (
          <div className="space-y-3" data-legal-source="">
            <p>
              <a
                className="underline"
                href="https://www.gnu.org/licenses/agpl-3.0.html"
                rel="license"
              >
                AGPL-3.0
              </a>
            </p>
            {operator.sourceRepositoryUrl ? (
              <p>
                <a
                  className="underline"
                  href={operator.sourceRepositoryUrl}
                  data-legal-operator="source"
                >
                  {t("ui.source")}
                </a>{" "}
                <bdi dir="ltr" className="break-all text-sm">
                  {operator.sourceRepositoryUrl}
                </bdi>
              </p>
            ) : (
              // Prompt 71 P2.2: no public repository is configured; the
              // source stays available on request (AGPL-3.0 section 13).
              <p data-legal-source-on-request="">{t("ui.sourceOnRequest")}</p>
            )}
            <a
              className="underline"
              href={prefixLocale("/legal/contact", locale)}
            >
              {t("ui.sourceOffer")}
            </a>
          </div>
        ) : null}
        {slug === "about" ? (
          <ul className="space-y-3" data-legal-maintainers="">
            {operator.maintainers.map((maintainer) => (
              <li
                key={maintainer.name}
                className="space-y-1 rounded-pk border border-pk-line p-4"
              >
                <p className="font-semibold">
                  <bdi>{maintainer.name}</bdi>
                </p>
                <p className="text-sm text-pk-ink-muted">{tFounder("role")}</p>
                <p className="flex flex-wrap gap-x-4">
                  {maintainer.profiles.map((profile) => (
                    <ExternalAnchor
                      key={profile.href}
                      href={profile.href}
                      newTabLabel={tLink("newTab")}
                      className="min-h-11 underline"
                    >
                      <span dir="ltr">{profile.label}</span>
                    </ExternalAnchor>
                  ))}
                </p>
              </li>
            ))}
          </ul>
        ) : null}
        {slug === "account-data" || slug === "privacy" || slug === "contact" ? (
          <a
            className="inline-flex min-h-11 min-w-11 items-center underline"
            href={prefixLocale("/member/privacy", locale)}
          >
            {t("ui.account")}
          </a>
        ) : null}
        {slug === "takedown" ? (
          <>
            <p>{t("ui.reportHint")}</p>
            {await LegalReportForm({ locale, query })}
          </>
        ) : null}
        {
          await LegalLinks({
            locale,
            slugs: ["contact", "changelog", "privacy"],
          })
        }
        <a
          className="inline-flex min-h-11 min-w-11 items-center underline"
          href={prefixLocale("/legal", locale)}
        >
          {t("ui.allPolicies")}
        </a>
      </main>
    </>
  );
}
type LegalTranslator = Awaited<ReturnType<typeof getTranslations>>;

/**
 * Prompt 70 P0-1/P0-2: the operator sentence a legal page shows after one of
 * its sections. It names a fact only when that fact is configured. When it is
 * missing, the page points to the support address if that one is set, and
 * otherwise says nothing about operator details at all.
 */
export function legalOperatorNotice(
  slug: LegalSlug | undefined,
  operator: OperatorConfig,
  t: LegalTranslator,
): { index: number; node: ReactNode } | null {
  const v = (chunks: ReactNode) => <bdi>{chunks}</bdi>;
  const fallback = operator.supportEmail ? (
    <p data-legal-operator="fallback">
      {t.rich("ui.operatorFallback", {
        email: operator.supportEmail,
        link: (chunks) => (
          <a
            className="underline"
            href={`mailto:${operator.supportEmail}`}
            dir="ltr"
          >
            {chunks}
          </a>
        ),
      })}
    </p>
  ) : null;
  if (slug === "terms") {
    const node = operator.entity ? (
      <p data-legal-operator="entity">
        {t.rich("ui.operatedBy", { entity: operator.entity, v })}
      </p>
    ) : (
      fallback
    );
    return node ? { index: 2, node } : null;
  }
  if (slug === "privacy") {
    const node =
      operator.entity && operator.address ? (
        <p data-legal-operator="controller" className="whitespace-pre-line">
          {t.rich("ui.controller", {
            entity: operator.entity,
            address: operator.address,
            v,
          })}
        </p>
      ) : (
        fallback
      );
    return node ? { index: 1, node } : null;
  }
  return null;
}
