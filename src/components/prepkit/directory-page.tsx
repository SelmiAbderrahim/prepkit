import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Breadcrumb } from "@/components/prepkit/breadcrumb";
import type { ReactNode } from "react";
import { StudyLinks, StudyOrdering } from "./study-links";

import { JsonLd } from "@/components/seo/json-ld";
import {
  type Locale,
  localeConfigs,
  parseLocale,
  prefixLocale,
} from "@/lib/i18n/config";
import { isPolicyStale } from "@/lib/prepkit/companies";
import {
  type DirectoryFamily,
  directoryHubPath,
  directoryPath,
} from "@/lib/prepkit/directory-pages";
import { isFeatureOn } from "@/lib/prepkit/features";
import { isPermanentlyLinkOnly } from "@/lib/prepkit/ingestion";
import { licenseName } from "@/lib/prepkit/license-labels";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { SOURCE_REPOSITORY_REGISTRY } from "@/lib/prepkit/registries";
import {
  roadmapListingNoticeSources,
  roadmapReadingFacts,
  withResourceReasons,
} from "@/lib/prepkit/roadmap-reading";
import { stepDescription } from "@/lib/prepkit/roadmap-step-text";
import { roadmapStepCount, roadmapSteps } from "@/lib/prepkit/roadmap-steps";
import {
  allSourcesFreeAndOpen,
  mergeAboutSections,
  pathChipValues,
  starterSteps,
  totalEffortHours,
} from "@/lib/prepkit/roadmap-timeline";
import { shownSummary } from "@/lib/prepkit/summary-boilerplate";
import {
  breadcrumbJsonLd,
  courseJsonLd,
  faqJsonLd,
  guideJsonLd,
  resourceListJsonLd,
} from "@/lib/seo/jsonld";
import { siteConfig } from "@/lib/seo/site";
import { db } from "@/server/db/client";
import { companyChangeHistory } from "@/server/prepkit/company-changes";
import {
  type DirectoryPageData,
  directoryIndex,
  readDirectoryPage,
} from "@/server/prepkit/directory-pages";
import type { PublicRoadmapNode } from "@/server/prepkit/roadmaps";
import { AttributionFooter } from "./attribution-footer";
import { CompanyChangeHistory } from "./company-changes/change-history";
import type { DirectoryMemberSlots } from "./detail/directory-members";
import { ListingCard } from "./listing-card";
import { AiPolicyNotice, LicenseNotice, SourceLanguageNotice } from "./notices";

import { roadmapSummary } from "./derived-roadmap";
import {
  OriginalQuestionLabel,
  OriginalQuestionLinks,
  originalChipClass,
} from "./original-questions/parts";
import { PageLicenses } from "./page-licenses";
import {
  FaqAccordion,
  RelatedRoadmaps,
  RoadmapAbout,
  RoadmapHero,
  RoadmapLegalRow,
  RoadmapSourceSection,
  hasSourceSection,
  roadmapResources,
} from "./roadmap-guided";

/** Selected resources rendered as full cards; the rest render as links. */
export const DIRECTORY_CARD_LIMIT = 24;

export type DirectoryProps = {
  params: Promise<{ locale: string; slug: string }>;
};

/**
 * Prompt 61: what the role route renders, and how it describes itself, when
 * no qualified role page has the slug (the approved roadmap aggregate).
 */
export type DirectoryFallback = {
  locale: Locale;
  slug: string;
};

export async function directoryMetadata(
  family: DirectoryFamily,
  props: DirectoryProps,
  fallback?: (input: DirectoryFallback) => Promise<Metadata>,
) {
  const { locale: raw, slug } = await props.params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const page = await readDirectoryPage(family, slug);
  if (!page && fallback) return fallback({ locale, slug });
  if (!page) notFound();
  const copy = page.editorial.copies[locale];
  if (!copy) notFound();
  const path = directoryPath(family, slug);
  const image = `${siteConfig.url}/${locale}${path}/og`;
  const metadata = prepkitMetadata({
    locale,
    path,
    title: copy.title,
    description: copy.description,
    visibility: "public",
  });
  return {
    ...metadata,
    openGraph: {
      ...metadata.openGraph,
      images: [{ url: image, width: 1200, height: 630, alt: copy.title }],
    },
    twitter: {
      card: "summary_large_image" as const,
      title: copy.title,
      description: copy.description,
      images: [image],
    },
  };
}

function RoadmapTree({ node }: { node: PublicRoadmapNode }) {
  return (
    <li>
      <h3 className="font-semibold">{node.title}</h3>
      {/* P1-30: template "is a step under …" filler is not shown. */}
      {stepDescription(node.directAnswer) ? (
        <p>{stepDescription(node.directAnswer)}</p>
      ) : null}
      {node.children.length ? (
        <ol className="ms-5 list-decimal space-y-4">
          {node.children.map((child) => (
            <RoadmapTree key={child.id} node={child} />
          ))}
        </ol>
      ) : null}
    </li>
  );
}

// Prompt 31 renders this inside the server tree; keeping this synchronous
// avoids an unnecessary nested suspension during raw-HTML SSR.
function RoadmapSection({
  page,
  locale,
  members,
  root,
  summary,
}: {
  page: DirectoryPageData;
  locale: Locale;
  /** Prompt 70 P3-3: the roadmap summary in the reader's language. */
  summary?: { text: string; lang: "en" | undefined };
  members?: DirectoryMemberSlots;
  /** The roadmap tree with the page's "why listed" on linked listings. */
  root?: PublicRoadmapNode;
}) {
  const roadmap = page.roadmap;
  if (!roadmap) return null;
  return (
    <section className="space-y-4" lang="en" dir="auto">
      {roadmap.origin === "derived" ? (
        <SourceLanguageNotice locale={locale} />
      ) : null}
      <h2 className="text-lg font-semibold">{roadmap.title}</h2>
      {roadmap.license === "cc-by-sa-4.0" ? (
        <LicenseNotice
          locale={locale}
          variant="share-alike"
          license={roadmap.license}
          work={roadmap.title}
          author={roadmap.attribution.party ?? ""}
        />
      ) : null}
      {/* The section is English source material; a translated PrepKit
          summary carries the page language instead. */}
      <p lang={summary ? (summary.lang ?? localeConfigs[locale].tag) : "en"}>
        {summary?.text ?? roadmap.description}
      </p>
      {members ? (
        <members.Checklist
          locale={locale}
          roadmapId={roadmap.id}
          root={root ?? roadmap.root}
        />
      ) : (
        <ol className="ms-5 list-decimal space-y-4">
          <RoadmapTree node={roadmap.root} />
        </ol>
      )}
      {roadmap.origin === "derived" ? (
        <AttributionFooter
          locale={locale}
          noticeOnPage
          source={{
            license: roadmap.license,
            sourceRepo: roadmap.sourceRepo,
            sourceCommit: roadmap.sourceCommit,
            lastSynced: roadmap.lastSynced,
            sourceUrl: roadmap.attribution.sourceUrl ?? "",
            party: roadmap.attribution.party ?? "",
            modificationNote: roadmap.attribution.modificationNote,
            notice: roadmap.attribution.notice,
          }}
        />
      ) : null}
    </section>
  );
}

/** The page's question references (same markup on every family). */
async function DirectoryQuestions({
  page,
  locale,
}: {
  page: DirectoryPageData;
  locale: Locale;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.directory" });
  const detail = await getTranslations({ locale, namespace: "prepkit.detail" });
  const registry = await getTranslations({
    locale,
    namespace: "prepkit.registries",
  });
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">{t("questions")}</h2>
      <SourceLanguageNotice locale={locale} />
      <ul className="space-y-4">
        {page.questions.map((question) => (
          <li
            key={question.id}
            className="rounded-pk-lg border border-pk-line p-4 [content-visibility:auto] [contain-intrinsic-block-size:auto_20rem]"
          >
            <a
              className="inline-flex min-h-11 min-w-11 items-center underline"
              href={question.externalUrl}
              rel="noopener noreferrer"
              lang="en"
              dir="auto"
            >
              {question.title}
            </a>
            {/* The internal question page is public; every visitor gets it. */}
            <Link
              prefetch={false}
              className="ms-3 inline-flex min-h-11 min-w-11 items-center text-sm underline"
              href={`/${locale}/questions/${question.slug}`}
            >
              {detail("questionDetails")}
              <span className="sr-only" lang="en" dir="auto">
                : {question.title}
              </span>
            </Link>
            <dl className="my-2 flex flex-wrap gap-2">
              <div className="flex">
                <dt className="sr-only">{detail("facts.difficulty")}</dt>
                <dd className={originalChipClass}>
                  {registry(`difficultyLevels.${question.difficulty}`)}
                </dd>
              </div>
              <div className="flex">
                <dt className="sr-only">{detail("facts.pattern")}</dt>
                <dd className={originalChipClass}>
                  {registry(`topics.${question.patternId}`)}
                </dd>
              </div>
            </dl>
            {question.license === "cc-by-sa-4.0" ? (
              <LicenseNotice
                locale={locale}
                variant="share-alike"
                license={question.license}
                work={question.title}
                author={question.attribution.party}
              />
            ) : null}
            <AttributionFooter
              locale={locale}
              noticeOnPage
              source={{
                license: question.license,
                sourceRepo: question.sourceRepo,
                sourceCommit: question.sourceCommit,
                lastSynced: question.lastSynced,
                ...question.attribution,
              }}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

export async function DirectoryPage({
  family,
  params,
  members,
  fallback,
}: DirectoryProps & {
  family: DirectoryFamily;
  /** Renders instead of a 404 when no qualified page has the slug. */
  fallback?: (input: DirectoryFallback) => Promise<ReactNode>;
  /**
   * Prompt 33: company and role pages double as the company and roadmap
   * detail pages, with save, report, key facts, and the progress checklist.
   * Only those route wrappers pass the slots.
   */
  members?: DirectoryMemberSlots;
}) {
  const { locale: raw, slug } = await params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const page = await readDirectoryPage(family, slug);
  if (!page && fallback) return fallback({ locale, slug });
  if (!page) notFound();
  const copy = page.editorial.copies[locale];
  if (!copy) notFound();
  const t = await getTranslations({ locale, namespace: "prepkit.directory" });
  const registry = await getTranslations({
    locale,
    namespace: "prepkit.registries",
  });
  const oq = await getTranslations({
    locale,
    namespace: "prepkit.originalQuestions",
  });
  const path = directoryPath(family, slug);
  // 3x prompt 14: the family hub is the parent, so every approved page sits
  // within home -> hub -> page.
  const hubs = await getTranslations({
    locale,
    namespace: "prepkit.directory.hubs",
  });
  const crumbs = [
    { name: "PrepKit", url: `/${locale}` },
    {
      name: hubs(`${family}.title`),
      url: `/${locale}${directoryHubPath(family)}`,
    },
    { name: copy.title, url: `/${locale}${path}` },
  ];
  // Bounded payload: the first cards render in full; any further selected
  // resources (a page may select up to 100) render as compact links.
  const reasons = copy.listingReasons ?? {};
  // Prompt 64 P1-3: a roadmap's step links are its reading list. A listing
  // a node links renders under that node (with its "why listed"); the
  // separate list keeps only the curated listings no node links, and the
  // reading paragraphs are generated from the same data.
  const reading = page.roadmap ? roadmapReadingFacts(page.roadmap.root) : null;
  const stepReading = reading !== null && reading.links > 0;
  const curated = stepReading
    ? page.listings.filter((item) => !reading.listingSlugs.has(item.slug))
    : page.listings;
  const cards = curated.slice(0, DIRECTORY_CARD_LIMIT);
  const overflow = curated.slice(DIRECTORY_CARD_LIMIT);
  const readingRoot =
    page.roadmap && stepReading
      ? withResourceReasons(page.roadmap.root, reasons)
      : undefined;
  const readingText = await getTranslations({
    locale,
    namespace: "prepkit.directory.reading",
  });
  const list = (items: string[]) =>
    new Intl.ListFormat(locale, { type: "conjunction" }).format(items);
  const SOURCE_NAMES = 6;
  const sourceNames = list(
    (reading?.sources ?? [])
      .slice(0, SOURCE_NAMES)
      .map((source) => source.party),
  );
  const related = (await directoryIndex()).filter((other) =>
    page.editorial.related.some(
      (ref) => ref.family === other.family && ref.slug === other.slug,
    ),
  );
  const facts = members
    ? await getTranslations({ locale, namespace: "prepkit" })
    : null;
  const actionTarget = !members
    ? null
    : page.company
      ? {
          type: "company" as const,
          id: page.company.id,
          title: page.company.name,
        }
      : page.roadmap
        ? {
            type: "roadmap" as const,
            id: page.roadmap.id,
            title: page.roadmap.title,
          }
        : null;
  const jsonLd = (
    <>
      <JsonLd data={breadcrumbJsonLd(crumbs)} />
      <JsonLd data={faqJsonLd(copy.faqs)} />
      <JsonLd
        data={guideJsonLd({
          title: copy.title,
          description: copy.description,
          path: prefixLocale(directoryPath(family, page.slug), locale),
          dateModified: page.updatedAt,
        })}
      />
      <JsonLd
        data={resourceListJsonLd(
          page.listings.map((item) => ({ name: item.title, url: item.url })),
        )}
      />
    </>
  );
  const licenseSources = [
    ...(page.roadmap?.origin === "derived"
      ? [
          {
            notice: page.roadmap.attribution.notice,
            license: page.roadmap.license,
            party: page.roadmap.attribution.party,
          },
        ]
      : []),
    ...page.questions.map((question) => ({
      notice: question.attribution.notice,
      license: question.license,
      party: question.attribution.party,
    })),
    ...(page.roadmap && stepReading
      ? roadmapListingNoticeSources(page.roadmap.root)
      : []),
    ...(curated.length ? cards : []).map((item) => ({
      notice: item.attribution.notice,
      license: item.license,
      party: item.attribution.party,
    })),
  ];
  const readingParagraphs =
    reading && stepReading
      ? [
          {
            heading: readingText("followsHeading"),
            marker: "follows",
            body: `${readingText("follows", {
              withReading: reading.stepsWithReading,
              steps: reading.steps,
              links: reading.links,
            })}${
              curated.length
                ? ` ${readingText("extra", { count: curated.length })}`
                : ""
            }`,
          },
          {
            heading: readingText("gapsHeading"),
            marker: "gaps",
            body: [
              reading.stepsWithout.length
                ? readingText("gapsSome", {
                    count: reading.stepsWithout.length,
                    steps: list(reading.stepsWithout.map((step) => step.title)),
                  })
                : readingText("gapsNone"),
              reading.sources.length > SOURCE_NAMES
                ? readingText("sourcesMost", { sources: sourceNames })
                : reading.sources.length
                  ? readingText("sources", { sources: sourceNames })
                  : null,
              readingText("thirdParty"),
            ]
              .filter(Boolean)
              .join(" "),
          },
        ]
      : [];
  // Prompt 66: a role page with its roadmap renders as a guided timeline.
  if (family === "role" && members && page.roadmap && facts) {
    const roadmap = page.roadmap;
    const stepNodes = roadmapSteps(roadmap.root);
    const chipResources = [
      ...roadmapResources(roadmap.root),
      ...curated.map((item) => ({
        priceModel: item.priceModel,
        license: item.license,
      })),
    ];
    const derived = roadmap.origin === "derived";
    const summary = await roadmapSummary(locale, roadmap.description);
    const guided = (
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-pk-content scroll-mt-16 px-4 pb-16 pt-6 outline-none sm:px-6 sm:pt-10"
        data-roadmap-layout="timeline"
      >
        {jsonLd}
        <members.Checklist
          locale={locale}
          roadmapId={roadmap.id}
          root={readingRoot ?? roadmap.root}
          origin={derived ? "derived" : "original"}
          hero={
            await RoadmapHero({
              locale,
              crumbs,
              crumbLabel: t("breadcrumbs"),
              eyebrow: t(`families.${family}`),
              title: copy.displayTitle ?? copy.title,
              summary: t("answerTemplate", { answer: copy.answer }),
              chips: {
                steps: stepNodes.length,
                hours: totalEffortHours(stepNodes),
                openSources: allSourcesFreeAndOpen(chipResources),
                reviewedAt: page.editorial.reviewedAt,
                // Prompt 68: starter chips; derived roadmaps have none.
                starter: derived
                  ? null
                  : pathChipValues(starterSteps(stepNodes)),
              },
              favorite: { targetId: roadmap.id, title: roadmap.title },
            })
          }
          pathIntro={
            <>
              {derived ? <SourceLanguageNotice locale={locale} /> : null}
              {/* Source-language title and description: one isolated
                  paragraph so the separator keeps its place in RTL pages. */}
              <p
                className="max-w-pk-prose text-[15px] leading-relaxed text-pk-ink-muted"
                dir="auto"
              >
                <strong className="font-semibold text-pk-ink" lang="en">
                  {roadmap.title}
                </strong>
                {" · "}
                {/* Prompt 70 P3-3: PrepKit's own summary is translated. */}
                <span lang={summary.lang}>{summary.text}</span>
              </p>
            </>
          }
        >
          {await RoadmapSourceSection({ locale, roadmap, noticeOnPage: true })}
          {
            await RoadmapAbout({
              locale,
              sections: mergeAboutSections([
                ...copy.sections,
                ...readingParagraphs,
              ]),
              facts: [
                {
                  label: facts("detail.facts.steps"),
                  value: new Intl.NumberFormat(locale).format(stepNodes.length),
                },
                {
                  label: facts("detail.facts.origin"),
                  value: facts(
                    `detail.facts.originValues.${derived ? "derived" : "original"}`,
                  ),
                },
                ...(roadmap.license
                  ? [
                      {
                        label: facts("detail.facts.license"),
                        value: (
                          <span lang="en">{licenseName(roadmap.license)}</span>
                        ),
                      },
                    ]
                  : []),
              ],
            })
          }
          {curated.length ? (
            <section
              aria-labelledby="roadmap-more-reading"
              className="space-y-4"
              data-directory-resources
            >
              <h2
                id="roadmap-more-reading"
                className="text-2xl font-semibold tracking-tight text-pk-ink"
              >
                {readingText("moreReading")}
              </h2>
              <ol className="grid gap-4 md:grid-cols-2">
                {cards.map((item) => (
                  <li
                    key={item.id}
                    className="flex min-w-0 [contain-intrinsic-block-size:auto_22rem] [content-visibility:auto]"
                  >
                    <ListingCard
                      locale={locale}
                      noticeOnPage
                      reason={reasons[item.slug]}
                      summaryClamp
                      className="w-full"
                      detailHref={`/${locale}/listings/${item.slug}`}
                      listing={{
                        ...item,
                        attribution: {
                          ...item.attribution,
                          license: item.license,
                          sourceRepo: item.sourceRepo,
                          sourceCommit: item.sourceCommit,
                          lastSynced: item.lastSynced,
                        },
                      }}
                    />
                    {item.type === "course" ? (
                      <JsonLd
                        data={courseJsonLd({
                          name: item.title,
                          description:
                            isPermanentlyLinkOnly({ url: item.url }) ||
                            SOURCE_REPOSITORY_REGISTRY.some(
                              (source) =>
                                source.id === item.sourceRepo &&
                                source.classification === "LINK_ONLY",
                            )
                              ? undefined
                              : (shownSummary(item.description) ?? undefined),
                          url: item.url,
                        })}
                      />
                    ) : null}
                  </li>
                ))}
              </ol>
              {overflow.length ? (
                <>
                  <h3 className="font-semibold">{t("moreResources")}</h3>
                  <ol
                    className="ms-5 list-decimal space-y-2"
                    start={cards.length + 1}
                  >
                    {overflow.map((item) => (
                      <li key={item.id}>
                        <Link
                          prefetch={false}
                          className="inline-flex min-h-11 min-w-11 items-center underline"
                          href={`/${locale}/listings/${item.slug}`}
                        >
                          <bdi lang="en">{item.title}</bdi>
                        </Link>
                        {reasons[item.slug] ? (
                          <p className="text-sm text-pk-ink-muted">
                            {reasons[item.slug]}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                </>
              ) : null}
            </section>
          ) : null}
          {page.questions.length
            ? await DirectoryQuestions({ page, locale })
            : null}
          <FaqAccordion heading={t("faq")} faqs={copy.faqs} />
          <RelatedRoadmaps
            heading={t("related")}
            all={{
              href: `/${locale}${directoryHubPath(family)}`,
              label: t("allInFamily", { family: hubs(`${family}.title`) }),
            }}
            items={related.map((other) => ({
              href: `/${locale}${directoryPath(other.family, other.slug)}`,
              title: other.editorial.copies[locale]?.title ?? "",
              kind: hubs(`${other.family}.title`),
            }))}
          />
          {await PageLicenses({ locale, sources: licenseSources })}
          {
            await RoadmapLegalRow({
              locale,
              targetId: roadmap.id,
              title: roadmap.title,
              sourceLink: hasSourceSection(roadmap),
            })
          }
        </members.Checklist>
      </main>
    );
    return <members.Boundary locale={locale}>{guided}</members.Boundary>;
  }
  const content = (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-pk-content space-y-8 px-4 py-8 outline-none sm:px-6"
    >
      {jsonLd}
      <Breadcrumb label={t("breadcrumbs")} items={crumbs} />
      <header className="max-w-pk-prose space-y-4">
        <p className="text-sm text-pk-ink-muted">{t(`families.${family}`)}</p>
        <h1 className="text-2xl font-semibold tracking-tight">{copy.title}</h1>
        <p data-directory-answer className="text-lg text-pk-ink-muted">
          {t("answerTemplate", { answer: copy.answer })}
        </p>
        <p className="text-sm">
          {t("reviewed")}{" "}
          <time dateTime={page.editorial.reviewedAt}>
            {new Intl.DateTimeFormat(locale, {
              dateStyle: "medium",
              timeZone: "UTC",
            }).format(new Date(page.editorial.reviewedAt))}
          </time>
        </p>
      </header>
      {actionTarget && members ? (
        <members.Actions
          locale={locale}
          targetType={actionTarget.type}
          targetId={actionTarget.id}
          title={actionTarget.title}
        />
      ) : null}
      {copy.sections.map((section) => (
        <section key={section.heading} className="max-w-pk-prose space-y-3">
          <h2 className="text-lg font-semibold">{section.heading}</h2>
          <p>{section.body}</p>
        </section>
      ))}
      {reading && stepReading ? (
        <>
          <section className="max-w-pk-prose space-y-3" data-reading-follows>
            <h2 className="text-lg font-semibold">
              {readingText("followsHeading")}
            </h2>
            <p>
              {readingText("follows", {
                withReading: reading.stepsWithReading,
                steps: reading.steps,
                links: reading.links,
              })}
              {curated.length
                ? ` ${readingText("extra", { count: curated.length })}`
                : null}
            </p>
          </section>
          <section className="max-w-pk-prose space-y-3" data-reading-gaps>
            <h2 className="text-lg font-semibold">
              {readingText("gapsHeading")}
            </h2>
            <p>
              {reading.stepsWithout.length
                ? readingText("gapsSome", {
                    count: reading.stepsWithout.length,
                    steps: list(reading.stepsWithout.map((step) => step.title)),
                  })
                : readingText("gapsNone")}{" "}
              {reading.sources.length > SOURCE_NAMES
                ? `${readingText("sourcesMost", { sources: sourceNames })} `
                : reading.sources.length
                  ? `${readingText("sources", { sources: sourceNames })} `
                  : null}
              {readingText("thirdParty")}
            </p>
          </section>
        </>
      ) : null}
      {family === "best" ? (
        <StudyOrdering locale={locale} pageId={`best-${page.slug}`} />
      ) : null}
      {page.company ? (
        <StudyLinks locale={locale} identity={`company:${page.company.slug}`} />
      ) : null}
      {page.company ? (
        <section className="space-y-4">
          <SourceLanguageNotice locale={locale} />
          <AiPolicyNotice
            locale={locale}
            status={
              page.company.policyStale ||
              page.company.verificationStatus === "unverified"
                ? "unknown"
                : page.company.allowsAI
            }
            verification={page.company.verificationStatus}
            sourceUrl={page.company.policySourceUrl}
            sourceDate={page.company.sourcePublishedAt}
            lastChecked={page.company.verifiedAt}
            stale={page.company.policyStale}
          />
          <p lang="en" dir="auto">
            {page.company.aiPolicyNotes}
          </p>
          {/* Prompt 67 C.5: the same change history as the policy index. */}
          {isFeatureOn("changeAlerts")
            ? await CompanyChangeHistory({
                locale,
                changes:
                  (
                    await companyChangeHistory(db, [page.company.id]).catch(
                      () => new Map(),
                    )
                  ).get(page.company.id) ?? [],
              })
            : null}
          {facts && members ? (
            <members.Facts
              locale={locale}
              facts={[
                {
                  label: facts("detail.facts.aiPolicy"),
                  value: `${facts(
                    `companies.allowsAI.${
                      page.company.policyStale ||
                      page.company.verificationStatus === "unverified"
                        ? "unknown"
                        : page.company.allowsAI
                    }`,
                  )} · ${facts(
                    `companies.verificationStatus.${page.company.verificationStatus}`,
                  )}`,
                },
                {
                  label: facts("detail.facts.policyChecked"),
                  value: (
                    <time dateTime={page.company.verifiedAt}>
                      {new Intl.DateTimeFormat(locale, {
                        dateStyle: "medium",
                        timeZone: "UTC",
                      }).format(new Date(page.company.verifiedAt))}
                    </time>
                  ),
                },
                {
                  label: facts("detail.facts.rounds"),
                  value: new Intl.NumberFormat(locale).format(
                    page.company.interviewProcess.length,
                  ),
                },
                {
                  label: facts("detail.facts.questions"),
                  value: new Intl.NumberFormat(locale).format(
                    page.questions.length,
                  ),
                },
              ]}
            />
          ) : null}
          <ol className="ms-5 list-decimal space-y-4" lang="en" dir="ltr">
            {page.company.interviewProcess.map((round) => (
              <li key={round.name} lang="en" dir="auto">
                {/* A list item, not a section: the round name is a label. */}
                <p className="font-semibold">{round.name}</p>
                <p>{round.format}</p>
                <p>{round.notes}</p>
                {round.roleScope ? <p>{round.roleScope}</p> : null}
                {round.regionScope ? <p>{round.regionScope}</p> : null}
                <AiPolicyNotice
                  locale={locale}
                  status={
                    !round.sourceUrl ||
                    !round.sourcePublishedAt ||
                    !round.verifiedAt ||
                    !round.evidenceStatus ||
                    round.evidenceStatus === "unverified" ||
                    isPolicyStale(round.verifiedAt, 90)
                      ? "unknown"
                      : round.allowsAI
                  }
                  verification={
                    round.evidenceStatus === "verified_primary"
                      ? "verified"
                      : round.evidenceStatus === "verified_corroborated"
                        ? "secondhand"
                        : "unverified"
                  }
                  sourceUrl={round.sourceUrl ?? null}
                  sourceDate={round.sourcePublishedAt ?? null}
                  lastChecked={round.verifiedAt ?? null}
                  stale={
                    round.allowsAI === "unknown" ||
                    !round.sourceUrl ||
                    !round.sourcePublishedAt ||
                    !round.verifiedAt ||
                    !round.evidenceStatus ||
                    round.evidenceStatus === "unverified" ||
                    isPolicyStale(round.verifiedAt, 90)
                  }
                />
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      {facts && members && page.roadmap ? (
        <members.Facts
          locale={locale}
          facts={[
            {
              label: facts("detail.facts.steps"),
              value: new Intl.NumberFormat(locale).format(
                roadmapStepCount(page.roadmap.root),
              ),
            },
            {
              label: facts("detail.facts.origin"),
              value: facts(
                `detail.facts.originValues.${
                  page.roadmap.origin === "derived" ? "derived" : "original"
                }`,
              ),
            },
            ...(page.roadmap.license
              ? [
                  {
                    label: facts("detail.facts.license"),
                    value: (
                      <span lang="en">{licenseName(page.roadmap.license)}</span>
                    ),
                  },
                ]
              : []),
          ]}
        />
      ) : null}
      <RoadmapSection
        summary={
          page.roadmap
            ? await roadmapSummary(locale, page.roadmap.description)
            : undefined
        }
        page={page}
        locale={locale}
        members={members}
        root={readingRoot}
      />
      {page.questions.length
        ? await DirectoryQuestions({ page, locale })
        : null}
      {/* 2026-12-09: PrepKit-written practice questions the page selects.
          The reader passes them on topic and language pages only, never on
          company pages, and each one carries the PrepKit-written label. */}
      {page.originalQuestions.length &&
      (family === "topic" || family === "language") ? (
        <section aria-labelledby="pk-dir-originals" className="space-y-4">
          <h2 id="pk-dir-originals" className="text-lg font-semibold">
            {oq("directory.heading")}
          </h2>
          <OriginalQuestionLabel text={oq("label")} />
          <OriginalQuestionLinks
            locale={locale}
            items={page.originalQuestions}
            difficulty={(id) =>
              oq("difficultyEstimate", {
                difficulty: registry(`difficultyLevels.${id}`),
              })
            }
          />
        </section>
      ) : null}
      {curated.length ? (
        <section className="space-y-4" data-directory-resources>
          <h2 className="text-lg font-semibold">
            {stepReading && readingText
              ? readingText("moreReading")
              : t("resources")}
          </h2>
          <ol className="grid gap-4 md:grid-cols-2">
            {cards.map((item) => (
              <li
                key={item.id}
                className="min-w-0 space-y-2 [content-visibility:auto] [contain-intrinsic-block-size:auto_38rem]"
              >
                {reasons[item.slug] ? (
                  <p className="text-sm" data-directory-reason>
                    <span className="font-semibold">{t("whyListed")}</span>{" "}
                    {reasons[item.slug]}
                  </p>
                ) : null}
                <ListingCard
                  locale={locale}
                  noticeOnPage
                  detailHref={`/${locale}/listings/${item.slug}`}
                  listing={{
                    ...item,
                    attribution: {
                      ...item.attribution,
                      license: item.license,
                      sourceRepo: item.sourceRepo,
                      sourceCommit: item.sourceCommit,
                      lastSynced: item.lastSynced,
                    },
                  }}
                />
                {item.type === "course" ? (
                  <JsonLd
                    data={courseJsonLd({
                      name: item.title,
                      description:
                        isPermanentlyLinkOnly({ url: item.url }) ||
                        SOURCE_REPOSITORY_REGISTRY.some(
                          (source) =>
                            source.id === item.sourceRepo &&
                            source.classification === "LINK_ONLY",
                        )
                          ? undefined
                          : (shownSummary(item.description) ?? undefined),
                      url: item.url,
                    })}
                  />
                ) : null}
              </li>
            ))}
          </ol>
          {overflow.length ? (
            <>
              <h3 className="font-semibold">{t("moreResources")}</h3>
              <ol
                className="ms-5 list-decimal space-y-2"
                start={cards.length + 1}
              >
                {overflow.map((item) => (
                  <li key={item.id}>
                    <Link
                      prefetch={false}
                      className="inline-flex min-h-11 min-w-11 items-center underline"
                      href={`/${locale}/listings/${item.slug}`}
                    >
                      <bdi lang="en">{item.title}</bdi>
                    </Link>
                    {reasons[item.slug] ? (
                      <p className="text-sm text-pk-ink-muted">
                        {reasons[item.slug]}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ol>
            </>
          ) : null}
        </section>
      ) : null}
      <section className="max-w-pk-prose space-y-4">
        <h2 className="text-lg font-semibold">{t("faq")}</h2>
        {copy.faqs.map((faq) => (
          <div key={faq.question}>
            <h3 className="font-semibold">{faq.question}</h3>
            <p>{faq.answer}</p>
          </div>
        ))}
      </section>
      <p>
        <Link
          prefetch={false}
          className="inline-flex min-h-11 min-w-11 items-center underline"
          href={`/${locale}${directoryHubPath(family)}`}
        >
          {t("allInFamily", { family: hubs(`${family}.title`) })}
        </Link>
      </p>
      {related.length ? (
        <nav aria-label={t("related")}>
          <h2 className="text-lg font-semibold">{t("related")}</h2>
          <ul>
            {related.map((other) => (
              <li key={`${other.family}:${other.slug}`}>
                <Link
                  prefetch={false}
                  className="inline-flex min-h-11 min-w-11 items-center underline"
                  href={`/${locale}${directoryPath(other.family, other.slug)}`}
                >
                  {other.editorial.copies[locale]?.title}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      {await PageLicenses({ locale, sources: licenseSources })}
    </main>
  );
  return members ? (
    <members.Boundary locale={locale}>{content}</members.Boundary>
  ) : (
    content
  );
}
