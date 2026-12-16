import { ExternalLink, Megaphone } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { DirectoryBacklinks } from "../directory-backlinks";
import { StudyLinks } from "../study-links";

import { pkButtonVariants } from "@/components/prepkit/button";
import { JsonLd } from "@/components/seo/json-ld";
import { type Locale, parseLocale } from "@/lib/i18n/config";
import { isPermanentlyLinkOnly } from "@/lib/prepkit/ingestion";
import { METADATA_ONLY_EDITORIAL_SOURCES } from "@/lib/prepkit/listing-editorial";
import { listingPublisher } from "@/lib/prepkit/listing-facts";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { questionPracticePath } from "@/lib/prepkit/question-modes";
import {
  CATEGORY_REGISTRY,
  SOURCE_REPOSITORY_REGISTRY,
} from "@/lib/prepkit/registries";
import {
  isThinMetadataListing,
  renderedListingEditorial,
} from "@/lib/prepkit/seo";
import { registryMessageKey } from "@/lib/prepkit/shell";
import { practiceIntentPath } from "@/lib/prepkit/sign-in-intent";
import { shownSummary } from "@/lib/prepkit/summary-boilerplate";
import {
  breadcrumbJsonLd,
  courseJsonLd,
  resourceJsonLd,
} from "@/lib/seo/jsonld";
import {
  type ListingDetailData,
  readListingDetail,
} from "@/server/prepkit/detail-pages";

import { listingTypeKeyInPrepkit } from "@/lib/prepkit/taxonomy-labels";
import { readRoadmapIndex } from "@/server/prepkit/roadmap-pages";
import { AttributionFooter } from "../attribution-footer";
import { newsletterSignupProps } from "../growth/newsletter-section";
import { NewsletterSignup } from "../growth/newsletter-signup";
import { LicenseNotice, SourceLanguageNotice } from "../notices";
import { PkTagWithIcon } from "../tag";
import { AddToRoadmap } from "./add-to-roadmap";
import {
  DetailActions,
  DetailBreadcrumbs,
  DetailSection,
  KeyFacts,
  LinkList,
} from "./detail-parts";
import { GuestOnly } from "./guest-only";
import { ListingEditorialSection } from "./listing-editorial";
import { MemberActionsBoundary } from "./member-boundary";

export type DetailProps = {
  params: Promise<{ locale: string; slug: string }>;
};

const PRICE_MODELS = new Set(["free", "freemium", "paid"]);

function safeHref(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

/** Link-only sources render as an outbound title/URL card with no copy. */
export function isLinkOnlyListing(listing: ListingDetailData["listing"]) {
  return (
    SOURCE_REPOSITORY_REGISTRY.find(
      (source) => source.id === listing.sourceRepo,
    )?.classification === "LINK_ONLY" ||
    isPermanentlyLinkOnly({ url: listing.url })
  );
}

function priceKey(listing: ListingDetailData["listing"]) {
  return PRICE_MODELS.has(listing.priceModel) ? listing.priceModel : "unknown";
}

/** Price model plus the stored amount, using the currency's own exponent. */
function priceText(
  locale: Locale,
  listing: ListingDetailData["listing"],
  label: string,
) {
  if (listing.priceMinor === null || !listing.currency) return label;
  const format = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: listing.currency,
  });
  const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
  return `${label} (${format.format(listing.priceMinor / 10 ** digits)})`;
}

async function listingCopy(locale: Locale, data: ListingDetailData) {
  const t = await getTranslations({ locale, namespace: "prepkit" });
  const { listing } = data;
  const type = t(listingTypeKeyInPrepkit(listing.type));
  const priceLabel = t(`ui.listing.price.${priceKey(listing)}`);
  const values = {
    title: listing.title,
    type,
    party: listing.attribution.party,
    price: priceLabel,
  };
  return { t, type, priceLabel, values };
}

export async function listingDetailMetadata(
  props: DetailProps,
): Promise<Metadata> {
  const { locale: raw, slug } = await props.params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const data = await readListingDetail(slug);
  if (!data) notFound();
  const { t, values } = await listingCopy(locale, data);
  const linkOnly = isLinkOnlyListing(data.listing);
  const editorial = renderedListingEditorial(data.listing);
  // Link-only records and thin metadata-only records (no reviewed PrepKit
  // notes) carry no original body worth indexing on their own; they stay
  // reachable (`follow`) without competing with directory pages.
  return prepkitMetadata({
    locale,
    path: `/listings/${slug}`,
    title: t("detail.listing.metaTitle", values),
    // Prompt 64 P1-4: a generic summary never becomes the description.
    description:
      shownSummary(editorial?.locales[locale].summary) ??
      t("detail.listing.metaDescription", values),
    visibility:
      linkOnly || isThinMetadataListing(data.listing) ? "utility" : "public",
  });
}

export async function ListingDetailPage(props: DetailProps) {
  const { locale: raw, slug } = await props.params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const data = await readListingDetail(slug);
  if (!data) notFound();
  const { listing } = data;
  const { t, type, priceLabel, values } = await listingCopy(locale, data);
  const [newsletter, roadmapIndex] = await Promise.all([
    newsletterSignupProps({
      locale,
      surface: "detail",
      compact: true,
    }),
    readRoadmapIndex(),
  ]);
  // P3.12: practice the listing's topic. An approved question on the topic
  // opens directly; otherwise the practice picker opens in the topic's mode.
  const practiceHref = data.practice
    ? `/${locale}${
        data.practice.questionSlug
          ? questionPracticePath(data.practice.questionSlug, data.practice.mode)
          : practiceIntentPath(data.practice.mode)
      }`
    : null;
  const linkOnly = isLinkOnlyListing(listing);
  const metadataOnly = METADATA_ONLY_EDITORIAL_SOURCES.has(
    listing.sourceRepo ?? "",
  );
  const editorial = renderedListingEditorial(listing);
  const shareAlike = listing.license === "cc-by-sa-4.0";
  const href = safeHref(listing.url);
  const host = href ? new URL(href).host : null;
  const path = `/${locale}/listings/${slug}`;
  const crumbs = [
    { name: "PrepKit", url: `/${locale}` },
    { name: t("directory.browse"), url: `/${locale}/browse` },
    { name: type, url: `/${locale}/types/${listing.type}` },
    { name: listing.title, url: path },
  ];
  const categoryLinks = listing.categories.flatMap((id) => {
    const entry = CATEGORY_REGISTRY.find((row) => row.id === id);
    return entry
      ? [
          {
            href: `/${locale}/categories/${entry.slug}`,
            label: t(`registries.${registryMessageKey(entry.nameKey)}`),
          },
        ]
      : [];
  });
  const parents = [
    ...data.parents.map((parent) => ({
      href: `/${locale}${parent.path}`,
      label: parent.titles[locale] ?? parent.titles.en ?? parent.path,
    })),
    ...categoryLinks,
    { href: `/${locale}/types/${listing.type}`, label: type },
  ];
  const list = (ids: string[], group: string) =>
    ids.map((id) => t(`registries.${group}.${id}`)).join(", ");
  const publisher = listingPublisher(listing);
  // P1-28: the direct answer under the title is real content, never a
  // template sentence: the reviewed PrepKit summary when one exists, else
  // the source description (in its own language). Share-alike text stays
  // inside its separately identified section; a link-only record states
  // that PrepKit only links to it.
  const answerInShareAlike = !editorial && !linkOnly && shareAlike;
  // Prompt 64 P1-4: generic summary sentences are never shown.
  const sourceSummary = shownSummary(listing.description);
  const editorialSummary = editorial
    ? shownSummary((editorial.locales[locale] ?? editorial.locales.en).summary)
    : null;
  const description = (answer: boolean) =>
    sourceSummary ? (
      <p
        className={answer ? "text-lg text-pk-ink-muted" : "text-pk-ink"}
        lang="en"
        dir="auto"
        {...(answer ? { "data-directory-answer": true } : {})}
      >
        {sourceSummary}
      </p>
    ) : null;
  const answer = editorialSummary ? (
    <p data-directory-answer className="text-lg text-pk-ink-muted">
      {editorialSummary}
    </p>
  ) : linkOnly ? (
    <p data-directory-answer className="text-lg text-pk-ink-muted">
      {t("detail.listing.linkOnlySummary", values)}
    </p>
  ) : answerInShareAlike ? null : (
    description(true)
  );
  const reviewed = listing.reviewedAt ? (
    <p className="text-sm text-pk-ink-muted">
      {t("directory.reviewed")}{" "}
      <time dateTime={listing.reviewedAt}>
        {new Intl.DateTimeFormat(locale, {
          dateStyle: "medium",
          timeZone: "UTC",
        }).format(new Date(listing.reviewedAt))}
      </time>
    </p>
  ) : null;

  return (
    // Prompt 70 P1-2: this page's leaves read `prepkit.detail.actions` only.
    <MemberActionsBoundary locale={locale} sections={["actions"]}>
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-pk-content px-4 py-8 outline-none sm:px-6"
      >
        <JsonLd data={breadcrumbJsonLd(crumbs)} />
        {listing.type === "course" ? (
          <JsonLd
            data={courseJsonLd({
              name: listing.title,
              description: linkOnly ? undefined : (sourceSummary ?? undefined),
              url: listing.url,
            })}
          />
        ) : !linkOnly ? (
          <JsonLd
            data={resourceJsonLd({
              type: listing.type,
              name: listing.title,
              description: sourceSummary ?? undefined,
              url: listing.url,
            })}
          />
        ) : null}
        <DetailBreadcrumbs locale={locale} crumbs={crumbs} />
        {/* P1-29: one centred reading column on phones; from lg the key
            facts, actions, and source and license credit sit in a right
            (inline-end) rail next to the content. */}
        {/* Prompt 70 P2-1: the second row is the flexible one, so a rail
            that grows (the report form opening) lengthens that row and
            never the header's: the main column keeps its position. */}
        <div
          className="mt-4 grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-10"
          data-listing-layout
        >
          <header className="min-w-0 max-w-pk-prose space-y-4 lg:col-start-1">
            <p className="text-sm text-pk-ink-muted">
              {t("detail.families.listing")} · {type}
            </p>
            <h1
              className="text-2xl font-semibold tracking-tight"
              lang="en"
              dir="auto"
            >
              {listing.title}
            </h1>
            {answer}
            {reviewed}
            {listing.sponsored ? (
              <PkTagWithIcon tone="warning" icon={<Megaphone />}>
                {t("ui.listing.sponsored")}
              </PkTagWithIcon>
            ) : null}
            {listing.sponsored && listing.disclosure ? (
              <p className="text-sm text-pk-ink-muted">
                <span className="font-medium text-pk-ink">
                  {t("ui.listing.disclosure")}:
                </span>{" "}
                {listing.disclosure}
              </p>
            ) : null}
            {href ? (
              <a
                href={href}
                rel={
                  listing.sponsored
                    ? "sponsored noopener noreferrer"
                    : "noopener noreferrer"
                }
                target="_blank"
                className={pkButtonVariants()}
              >
                {t("detail.listing.open")}
                <span className="sr-only">
                  : <span lang="en">{listing.title}</span>{" "}
                  {t("ui.listing.opensOriginal")}
                </span>
                <ExternalLink aria-hidden />
              </a>
            ) : null}
          </header>
          <aside
            aria-label={t("detail.sections.keyFacts")}
            className="min-w-0 space-y-6 lg:col-start-2 lg:row-span-2 lg:row-start-1"
            data-listing-rail
          >
            <DetailActions
              locale={locale}
              targetType="listing"
              targetId={listing.id}
              title={listing.title}
              upvotes={listing.upvotes}
              copyrightLink={false}
            />
            <KeyFacts
              locale={locale}
              // P3.11 / P1-28: facts with no recorded value are left out,
              // never shown as "None listed" or "Unknown". The license is
              // named once, in the source and license block below.
              facts={[
                { label: t("detail.facts.type"), value: type },
                // Content-depth 2026-12-10: a level appears only when the
                // source states one; "unknown" is left out, never guessed.
                ...(listing.difficulty !== "unknown"
                  ? [
                      {
                        label: t("detail.facts.difficulty"),
                        value: t(
                          `registries.difficultyLevels.${listing.difficulty}`,
                        ),
                      },
                    ]
                  : []),
                {
                  label: t("detail.facts.price"),
                  value: priceText(locale, listing, priceLabel),
                },
                ...(listing.tags.length
                  ? [
                      {
                        label: t("detail.facts.topics"),
                        value: list(listing.tags, "topics"),
                      },
                    ]
                  : []),
                ...(listing.roles.length
                  ? [
                      {
                        label: t("detail.facts.roles"),
                        value: list(listing.roles, "roles"),
                      },
                    ]
                  : []),
                ...(listing.languages.length
                  ? [
                      {
                        label: t("detail.facts.languages"),
                        value: list(listing.languages, "languages"),
                      },
                    ]
                  : []),
                ...(publisher
                  ? [
                      {
                        label: t("detail.facts.publisher"),
                        value: <span dir="auto">{publisher}</span>,
                      },
                    ]
                  : []),
                ...(host
                  ? [
                      {
                        label: t("detail.facts.website"),
                        value: <span dir="ltr">{host}</span>,
                      },
                    ]
                  : []),
              ]}
            />
            <DetailSection id="source" heading={t("detail.sections.source")}>
              {linkOnly ? (
                <LicenseNotice
                  locale={locale}
                  variant="link-only"
                  license={listing.license}
                  work={listing.title}
                  author={listing.attribution.party}
                />
              ) : null}
              <AttributionFooter
                locale={locale}
                takedownTarget={{ type: "listing", id: listing.id }}
                source={{
                  ...listing.attribution,
                  license: listing.license,
                  sourceRepo: listing.sourceRepo,
                  sourceCommit: listing.sourceCommit,
                  lastSynced: listing.lastSynced,
                  record: { kind: "listing", type: listing.type },
                }}
              />
            </DetailSection>
          </aside>
          <div className="min-w-0 space-y-8 lg:col-start-1">
            {practiceHref && data.practice ? (
              <p
                className="flex max-w-pk-prose flex-col gap-1"
                data-listing-practice
              >
                <a
                  href={practiceHref}
                  className={pkButtonVariants({ variant: "secondary" })}
                  aria-describedby="listing-practice-help"
                >
                  {t("detail.listing.practiceTopic")}
                </a>
                <span
                  id="listing-practice-help"
                  className="text-sm text-pk-ink-muted"
                >
                  {data.practice.questionSlug
                    ? t("detail.listing.practiceTopicHelp", {
                        topic: t(`registries.topics.${data.practice.topicId}`),
                      })
                    : t("detail.listing.practiceTopicPicker", {
                        mode: t(`interview.modes.${data.practice.mode}`),
                      })}
                </span>
              </p>
            ) : null}
            <AddToRoadmap
              locale={locale}
              listingId={listing.id}
              title={listing.title}
              roadmaps={roadmapIndex.items.map((item) => ({
                id: item.id,
                title: item.title,
                href: item.href,
              }))}
            />
            {!linkOnly ? <SourceLanguageNotice locale={locale} /> : null}
            {!linkOnly && shareAlike ? (
              <section
                aria-label={t("ui.licenseNotice.shareAlikeTitle")}
                className="max-w-pk-prose space-y-3 rounded-pk-lg border border-pk-info/30 p-4"
              >
                <LicenseNotice
                  locale={locale}
                  variant="share-alike"
                  license={listing.license}
                  work={listing.title}
                  author={listing.attribution.party}
                />
                {description(answerInShareAlike)}
              </section>
            ) : !linkOnly && editorial ? (
              <div className="max-w-pk-prose">{description(false)}</div>
            ) : null}
            {!linkOnly && metadataOnly ? (
              <section
                aria-labelledby="metadata-note"
                className="max-w-pk-prose space-y-3"
                data-metadata-only-editorial
              >
                <h2 id="metadata-note" className="text-lg font-semibold">
                  {t("detail.editorial.metadataHeading")}
                </h2>
                <p className="text-sm text-pk-ink-muted">
                  {t("detail.editorial.metadataNotice")}
                </p>
                <dl className="grid gap-2 text-sm">
                  {[
                    {
                      label: t("detail.editorial.metadataTitle"),
                      value: <bdi lang="en">{listing.title}</bdi>,
                    },
                    {
                      label: t("detail.editorial.metadataCollection"),
                      value: <bdi dir="ltr">{listing.sourceRepo}</bdi>,
                    },
                  ].map((fact) => (
                    <div key={fact.label}>
                      <dt className="font-medium">{fact.label}</dt>
                      <dd>{fact.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ) : editorial ? (
              <ListingEditorialSection
                locale={locale}
                editorial={editorial}
                sourceCommit={listing.sourceCommit}
                summaryShown
              />
            ) : null}
            <StudyLinks locale={locale} identity={`listing:${listing.slug}`} />
            <DirectoryBacklinks
              locale={locale}
              kind="listing"
              slug={listing.slug}
            />
            <DetailSection id="parents" heading={t("detail.sections.parents")}>
              <LinkList links={parents} />
            </DetailSection>
            <GuestOnly>
              <NewsletterSignup {...newsletter} />
            </GuestOnly>
          </div>
        </div>
      </main>
    </MemberActionsBoundary>
  );
}
