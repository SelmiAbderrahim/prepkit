import type { ReactNode } from "react";

import type { Locale } from "@/lib/i18n/config";
import { cn } from "@/lib/utils";

import { LazyFavoriteToggle } from "./detail/lazy-favorite-toggle";
import { PkTag, type PkTagTone } from "./tag";

/**
 * Prompt 70 P1-1 (budget): everything a result card shows, already
 * localized on the server. A results page hands a client list only these
 * fields, so its flight payload carries data instead of one element tree
 * per card; the server HTML is the same markup either way.
 */
export type ListingCardModel = {
  /** Page-unique base of the card's element ids; also its React key. */
  titleId: string;
  title: string;
  /** The original resource (http or https only); null renders plain text. */
  href: string | null;
  /** A sponsored link (`rel="sponsored"`). */
  sponsored?: true;
  /** Defaults to 3. */
  headingLevel?: 2;
  tags: ListingCardTag[];
  /** Prompt 66 5.2: "why it is listed" lead line. */
  reason?: string;
  /** `editorial`: a PrepKit summary in the page locale. */
  summary?: { text: string; editorial?: true };
  disclosure?: string;
  topics?: string[];
  host: string | null;
  credit: ListingCardCredit;
  /** The author or source credited on the card. */
  party: string;
  detailHref?: string;
  /**
   * Link to `#source` on the detail page instead of a full attribution
   * disclosure (pages that print notices once).
   */
  provenance?: true;
  /** Listing id for the save toggle. */
  bookmarkId?: string;
  /** A share-alike or sponsorship notice may make the card taller. */
  requiredNotice?: true;
};

export type ListingCardTag = {
  label: string;
  /** Defaults to neutral. */
  tone?: PkTagTone;
  icon?: "languages" | "megaphone";
  /**
   * The source-language note: the tag is a `role="note"` named with
   * `labels.sourceLanguageEnglish`.
   */
  note?: true;
};

export type ListingCardCredit =
  /** A license id from `labels.licenses` (sent once per list). */
  | { kind: "license"; id: string }
  | { kind: "linkOnly" }
  | { kind: "text"; text: string }
  | { kind: "none" };

export type ListingCardLicense = {
  short: string;
  /** The official name, only when it differs from the short one. */
  full?: string;
  url?: string;
};

/** Labels shared by every card of a list, sent once. */
export type ListingCardLabels = {
  /** License names and links by license id, for the cards' credit lines. */
  licenses: Record<string, ListingCardLicense>;
  sourceLanguageEnglish: string;
  opensOriginal: string;
  topics: string;
  details: string;
  sourceAndLicense: string;
  prepkitSummary: string;
  disclosure: string;
  whyListed: string;
  linkOnly: string;
  linkOnlyExplain: string;
  linkOnlyMore: string;
  /**
   * Prompt 70 P1-1: id of one hidden "(opens in a new tab)" element the
   * list renders once; title links point to it with `aria-describedby`
   * instead of carrying the sentence in every card.
   */
  opensOriginalId?: string;
  /** The attribution page, linked from the "Linked only" explanation. */
  attributionHref: string;
};

/**
 * Server-only parts a card may need in some contexts (a share-alike notice,
 * a clamped summary, a full attribution disclosure). Each replaces the
 * default rendering of its row when given.
 */
export type ListingCardSlots = {
  notice?: ReactNode;
  summary?: ReactNode;
  attribution?: ReactNode;
};

/** Whole class names: Tailwind drops a class it only sees in pieces. */
const TAG_ICON_CLASS = {
  languages: "pk-icon-languages",
  megaphone: "pk-icon-megaphone",
} as const satisfies Record<NonNullable<ListingCardTag["icon"]>, string>;

function TagView({ tag, note }: { tag: ListingCardTag; note: string }) {
  const icon = tag.icon ? (
    <span aria-hidden className={`pk-icon ${TAG_ICON_CLASS[tag.icon]} me-1`} />
  ) : null;
  if (tag.note)
    // Source-language notice, compact: "EN" with the full localized notice
    // as its accessible name and tooltip.
    return (
      <span role="note" title={note} aria-label={note} className="inline-flex">
        <PkTag tone={tag.tone}>
          {icon}
          <span aria-hidden lang="en">
            {tag.label}
          </span>
        </PkTag>
      </span>
    );
  return (
    <PkTag tone={tag.tone}>
      {icon}
      {tag.label}
    </PkTag>
  );
}

function CreditView({
  credit,
  party,
  labels,
}: {
  credit: ListingCardCredit;
  party: string;
  labels: ListingCardLabels;
}) {
  if (credit.kind === "none") return null;
  if (credit.kind === "text") return <span>{credit.text}</span>;
  const entry =
    credit.kind === "license" ? labels.licenses[credit.id] : undefined;
  const license =
    credit.kind === "linkOnly" ? (
      // Prompt 70 P2-7: a native disclosure, so the explanation opens by
      // keyboard and touch. Flow content: never inside a <p>.
      <details className="pk-link-only" data-pk-link-only>
        <summary className="list-none">{labels.linkOnly}</summary>
        <span>
          {labels.linkOnlyExplain}{" "}
          <a href={labels.attributionHref} className="underline">
            {labels.linkOnlyMore}
          </a>
        </span>
      </details>
    ) : entry?.url ? (
      <a
        href={entry.url}
        rel="license noopener noreferrer"
        target="_blank"
        lang="en"
        // The full name only when it differs from the short one; it is
        // also the link's accessible description.
        title={entry.full}
        className="rounded-pk underline underline-offset-2"
      >
        {entry.short}
      </a>
    ) : (
      <span lang="en" title={entry?.full}>
        {entry?.short ?? ""}
      </span>
    );
  return (
    <>
      {license}
      <span aria-hidden>·</span>
      <span dir="auto" className="break-words">
        {party}
      </span>
    </>
  );
}

/**
 * Directory result card markup. The title links to the original resource;
 * the card always carries its source and license credit, and a sponsored
 * entry is labelled with its disclosure. Descriptions stay in the source
 * language. Pure and synchronous: rendered by the server `ListingCard` and
 * by the client `ListingCardList`.
 */
export function ListingCardView({
  locale,
  model,
  labels,
  slots,
  className,
}: {
  locale: Locale;
  model: ListingCardModel;
  labels: ListingCardLabels;
  slots?: ListingCardSlots;
  className?: string;
}) {
  const Heading = `h${model.headingLevel ?? 3}` as "h2" | "h3";
  const { titleId } = model;
  return (
    <article
      className={cn("pk-card", className)}
      data-pk-listing-card
      // Cards that must show a share-alike or sponsorship notice may be
      // taller than the compact target (prompt 61 P3.3).
      data-pk-required-notice={model.requiredNotice ? "" : undefined}
    >
      <div className="pk-card-tags">
        {model.tags.map((tag) => (
          <TagView
            key={`${tag.tone}:${tag.label}`}
            tag={tag}
            note={labels.sourceLanguageEnglish}
          />
        ))}
      </div>
      <Heading className="pk-card-title">
        {model.href ? (
          <a
            href={model.href}
            rel={
              model.sponsored
                ? "sponsored noopener noreferrer"
                : "noopener noreferrer"
            }
            target="_blank"
            aria-describedby={labels.opensOriginalId}
          >
            <span id={titleId} lang="en" dir="auto" className="break-words">
              {model.title}
            </span>
            <span aria-hidden className="pk-icon pk-icon-external ms-1" />
            {labels.opensOriginalId ? null : (
              <span className="sr-only">{labels.opensOriginal}</span>
            )}
          </a>
        ) : (
          <span id={titleId} lang="en" dir="auto">
            {model.title}
          </span>
        )}
      </Heading>
      {model.reason ? (
        <p className="text-sm leading-5 text-pk-ink" data-directory-reason>
          <span className="font-semibold">{labels.whyListed}</span>{" "}
          {model.reason}
        </p>
      ) : null}
      {slots?.notice ?? null}
      {slots?.summary ??
        (model.summary ? (
          <p
            lang={model.summary.editorial ? undefined : "en"}
            dir={model.summary.editorial ? undefined : "auto"}
            className="pk-card-summary"
            data-pk-card-summary
          >
            {model.summary.editorial ? (
              <span className="font-medium text-pk-ink">
                {labels.prepkitSummary}:{" "}
              </span>
            ) : null}
            {model.summary.text}
          </p>
        ) : null)}
      {model.disclosure ? (
        <p className="text-xs text-pk-ink-muted">
          <span className="font-medium text-pk-ink">{labels.disclosure}:</span>{" "}
          {model.disclosure}
        </p>
      ) : null}
      {model.topics?.length ? (
        <ul className="pk-card-topics" aria-label={labels.topics}>
          {model.topics.map((topic) => (
            <li key={topic}>
              <PkTag>{topic}</PkTag>
            </li>
          ))}
        </ul>
      ) : null}
      {/* Block text, not flex: the license link stays an inline link in a
          sentence (target-size exception) and the line wraps naturally. */}
      <div className="pk-card-credit" data-pk-card-credit>
        {model.host ? (
          <span className="pk-card-host">
            <span aria-hidden className="pk-icon pk-icon-globe" />
            <bdi dir="ltr" className="truncate">
              {model.host}
            </bdi>
          </span>
        ) : null}
        {model.host && model.credit.kind !== "none" ? (
          <span aria-hidden>·</span>
        ) : null}
        <CreditView credit={model.credit} party={model.party} labels={labels} />
      </div>
      <div className="pk-card-actions">
        {model.detailHref ? (
          // Prompt 70 P1-1: a plain link named "Details" plus the card's
          // title (by reference, not a second copy of the title text).
          <a
            id={`${titleId}-details`}
            href={model.detailHref}
            aria-labelledby={`${titleId}-details ${titleId}`}
            className="pk-card-link rounded-pk"
          >
            {labels.details}
          </a>
        ) : null}
        {model.detailHref && model.provenance ? (
          // Prompt 70 P1-1: a results page prints its license notices once
          // (`PageLicenses`); the repository, version and change note are
          // one link away in the detail page's Source section.
          <a
            id={`${titleId}-source`}
            href={`${model.detailHref}#source`}
            aria-labelledby={`${titleId}-source ${titleId}`}
            className="pk-card-link"
            data-pk-provenance-link
          >
            {labels.sourceAndLicense}
          </a>
        ) : (
          (slots?.attribution ?? null)
        )}
        {model.bookmarkId ? (
          <div className="ms-auto">
            <LazyFavoriteToggle
              locale={locale}
              targetType="listing"
              targetId={model.bookmarkId}
              title={model.title}
            />
          </div>
        ) : null}
      </div>
    </article>
  );
}
