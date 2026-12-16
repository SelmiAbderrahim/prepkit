import { getTranslations } from "next-intl/server";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { isPermanentlyLinkOnly } from "@/lib/prepkit/ingestion";
import { legalPath } from "@/lib/prepkit/legal";
import { licenseLabel } from "@/lib/prepkit/license-labels";
import { SOURCE_REPOSITORY_REGISTRY } from "@/lib/prepkit/registries";
import { shownSummary } from "@/lib/prepkit/summary-boilerplate";

import { listingTypeKeyInPrepkit } from "@/lib/prepkit/taxonomy-labels";
import {
  AttributionFooter,
  type AttributionSource,
} from "./attribution-footer";
import { ClampedText } from "./clamped-text";
import { LINK_ONLY_LICENSE_ID } from "./link-only-license";
import {
  type ListingCardLabels,
  type ListingCardLicense,
  type ListingCardModel,
  type ListingCardTag,
  ListingCardView,
} from "./listing-card-view";
import { LicenseNotice } from "./notices";

export type ListingCardData = {
  id?: string;
  slug: string;
  title: string;
  description: string;
  url: string;
  type: string;
  difficulty: string;
  priceModel: string;
  sponsored: boolean;
  featured?: boolean;
  disclosure: string | null;
  tags: string[];
  attribution: AttributionSource;
  /** Prompt 60: localized PrepKit summaries when the editorial is current. */
  editorialSummaries?: Record<string, string> | null;
};

const DIFFICULTY_TONES = {
  easy: "success",
  medium: "warning",
  hard: "danger",
} as const;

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

type Translator = (
  key: string,
  values?: Record<string, string | number>,
) => string;

/** Labels every card of a list shares (`ListingCardView`). */
export function listingCardLabels(
  t: Translator,
  locale: Locale,
  /** License ids the cards credit (`ListingCardData.attribution.license`). */
  licenseIds: readonly (string | null | undefined)[] = [],
): ListingCardLabels {
  return {
    licenses: cardLicenses(licenseIds),
    sourceLanguageEnglish: t("attribution.sourceLanguageEnglish"),
    opensOriginal: t("ui.listing.opensOriginal"),
    topics: t("ui.listing.topics"),
    details: t("ui.listing.detailsShort"),
    sourceAndLicense: t("attribution.sourceAndLicense"),
    prepkitSummary: t("ui.listing.prepkitSummary"),
    disclosure: t("ui.listing.disclosure"),
    whyListed: t("directory.whyListed"),
    linkOnly: t("ui.licenseNotice.linkOnly"),
    linkOnlyExplain: t("ui.licenseNotice.linkOnlyExplain"),
    linkOnlyMore: t("ui.licenseNotice.linkOnlyMore"),
    attributionHref: prefixLocale(legalPath("attribution"), locale),
  };
}

/** Short name, official name (when different) and link per license id. */
export function cardLicenses(
  ids: readonly (string | null | undefined)[],
): Record<string, ListingCardLicense> {
  const out: Record<string, ListingCardLicense> = {};
  for (const id of ids) {
    if (!id || out[id]) continue;
    const license = licenseLabel(id);
    const short = license?.short ?? "";
    out[id] = {
      short,
      ...(license?.full && license.full !== short
        ? { full: license.full }
        : {}),
      ...(license?.url ? { url: license.url } : {}),
    };
  }
  return out;
}

export type ListingCardOptions = {
  headingLevel?: 2 | 3;
  /** Internal detail page (prompt 33); the title still opens the original. */
  detailHref?: string;
  /** Requires the member-actions context supplied by the page. */
  showBookmark?: boolean;
  /** Prompt 64 P1-5: the page renders `PageLicenses`; link the notice. */
  noticeOnPage?: boolean;
  /** Prompt 66 5.2: the page's "why it is listed" as a lead line. */
  reason?: string;
  /** Prompt 70 P1-1: a short page-unique id base (a results list). */
  titleId?: string;
};

/**
 * Prompt 70 P1-1 (budget): the localized fields a card shows. Licence
 * texts, source blocks and long descriptions stay on the server; the
 * summary is the clamped two-line text the card prints anyway.
 */
export function listingCardModel(
  t: Translator,
  locale: Locale,
  listing: ListingCardData,
  options: ListingCardOptions = {},
): ListingCardModel {
  const href = safeHref(listing.url);
  const classification = SOURCE_REPOSITORY_REGISTRY.find(
    (source) => source.id === listing.attribution.sourceRepo,
  )?.classification;
  const linkOnly =
    classification === "LINK_ONLY" ||
    isPermanentlyLinkOnly({ url: listing.url });
  const shareAlike = listing.attribution.license === "cc-by-sa-4.0";
  // Prompt 64 P1-4: a generic summary sentence is not shown.
  const editorialSummary = shownSummary(listing.editorialSummaries?.[locale]);
  const sourceSummary = shownSummary(listing.description);
  // Prompt 62 P1-23: an unknown level or price is no fact, so no badge.
  const price = PRICE_MODELS.has(listing.priceModel)
    ? listing.priceModel
    : null;
  const difficultyTone =
    DIFFICULTY_TONES[listing.difficulty as keyof typeof DIFFICULTY_TONES];
  const licensed = Boolean(
    listing.attribution.license && listing.attribution.sourceRepo,
  );
  const tags: ListingCardTag[] = [];
  if (listing.featured)
    tags.push({ label: t("directory.featured"), tone: "accent" });
  tags.push({
    label: t(listingTypeKeyInPrepkit(listing.type)),
    tone: "accent",
  });
  if (difficultyTone)
    tags.push({
      label: t(`registries.difficultyLevels.${listing.difficulty}`),
      tone: difficultyTone,
    });
  if (price) tags.push({ label: t(`ui.listing.price.${price}`) });
  if (!linkOnly && !editorialSummary)
    tags.push({ label: "EN", icon: "languages", note: true });
  if (listing.sponsored)
    tags.push({
      label: t("ui.listing.sponsored"),
      tone: "warning",
      icon: "megaphone",
    });
  const summaryText = linkOnly ? null : (editorialSummary ?? sourceSummary);
  const titleId = options.titleId ?? `pk-card-${listing.id ?? listing.slug}`;
  const provenanceLink = Boolean(
    licensed && options.detailHref && options.noticeOnPage,
  );
  const topics = listing.tags
    .slice(0, 3)
    .map((tag) => t(`registries.topics.${tag}`));
  // Prompt 70 P1-1: optional fields are omitted, not sent as defaults.
  return {
    titleId,
    title: listing.title,
    href,
    ...(listing.sponsored ? { sponsored: true as const } : {}),
    ...(options.headingLevel === 2 ? { headingLevel: 2 as const } : {}),
    tags,
    ...(options.reason ? { reason: options.reason } : {}),
    ...(summaryText
      ? {
          summary: editorialSummary
            ? { text: summaryText, editorial: true as const }
            : { text: summaryText },
        }
      : {}),
    ...(listing.sponsored && listing.disclosure
      ? { disclosure: listing.disclosure }
      : {}),
    ...(topics.length ? { topics } : {}),
    host: href ? new URL(href).host.replace(/^www\./, "") : null,
    credit: !licensed
      ? {
          kind: "text",
          text: t("ui.listing.originalDescription", {
            party: listing.attribution.party,
          }),
        }
      : listing.attribution.license === LINK_ONLY_LICENSE_ID
        ? { kind: "linkOnly" }
        : { kind: "license", id: listing.attribution.license ?? "" },
    party: listing.attribution.party,
    ...(options.detailHref ? { detailHref: options.detailHref } : {}),
    ...(provenanceLink ? { provenance: true as const } : {}),
    ...(options.showBookmark && listing.id ? { bookmarkId: listing.id } : {}),
    ...(shareAlike || (listing.sponsored && listing.disclosure)
      ? { requiredNotice: true as const }
      : {}),
  };
}

/**
 * Directory result card (server). Builds the card model and renders the
 * shared `ListingCardView`, adding the server-only parts: a share-alike
 * notice, the clamped summary and, where the page does not print notices
 * once, the full attribution disclosure.
 */
export async function ListingCard({
  locale,
  listing,
  headingLevel = 3,
  className,
  detailHref,
  showBookmark = false,
  noticeOnPage = false,
  reason,
  summaryClamp = false,
}: {
  locale: Locale;
  listing: ListingCardData;
  headingLevel?: 2 | 3;
  className?: string;
  detailHref?: string;
  showBookmark?: boolean;
  noticeOnPage?: boolean;
  reason?: string;
  /** Prompt 66 5.2: three-line summary with "Show more" instead of two. */
  summaryClamp?: boolean;
}) {
  const t = (await getTranslations({
    locale,
    namespace: "prepkit",
  })) as unknown as Translator;
  const model = listingCardModel(t, locale, listing, {
    headingLevel,
    ...(detailHref ? { detailHref } : {}),
    showBookmark,
    noticeOnPage,
    ...(reason ? { reason } : {}),
  });
  const labels = listingCardLabels(t, locale, [listing.attribution.license]);
  const licensed = model.credit.kind !== "text";
  return (
    <ListingCardView
      locale={locale}
      model={model}
      labels={labels}
      className={className}
      slots={{
        notice: listingCardNotice(locale, listing),
        summary:
          summaryClamp && model.summary ? (
            <ClampedText
              lang={model.summary.editorial ? undefined : "en"}
              dir={model.summary.editorial ? undefined : "auto"}
              className="break-words text-sm leading-5 text-pk-ink-muted"
              moreLabel={t("detail.timeline.showMore")}
              lessLabel={t("detail.timeline.showLess")}
            >
              {model.summary.editorial ? (
                <span className="font-medium text-pk-ink">
                  {labels.prepkitSummary}:{" "}
                </span>
              ) : null}
              {model.summary.text}
            </ClampedText>
          ) : undefined,
        attribution:
          licensed && !model.provenance ? (
            <AttributionFooter
              locale={locale}
              source={{
                ...listing.attribution,
                record: { kind: "listing", type: listing.type },
              }}
              disclosureOnly
              noticeOnPage={noticeOnPage}
            />
          ) : undefined,
      }}
    />
  );
}

/** The share-alike notice a CC BY-SA card must show, or nothing. */
export function listingCardNotice(locale: Locale, listing: ListingCardData) {
  return listing.attribution.license === "cc-by-sa-4.0" ? (
    <LicenseNotice
      locale={locale}
      variant="share-alike"
      license="cc-by-sa-4.0"
      work={listing.title}
      author={listing.attribution.party}
    />
  ) : undefined;
}
