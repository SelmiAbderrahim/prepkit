import { legalPath } from "@/lib/prepkit/legal";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import type { ReactNode } from "react";

import { Breadcrumb } from "@/components/prepkit/breadcrumb";
import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { roadmapPracticePath } from "@/lib/prepkit/roadmap-practice";
import type { FavoriteTargetType } from "@/lib/prepkit/roadmaps";

import { FavoriteToggle } from "./favorite-toggle";
import { GuestSyncOffer } from "./guest-sync-offer";
import { ReportEntry } from "./report-entry";
import { UpvoteButton } from "./upvote-button";

/**
 * Server-rendered building blocks shared by every detail page (prompt 33):
 * breadcrumbs, key facts, steps, FAQ, link lists, and the member action
 * bar. Only the action bar contains client leaves.
 */
export async function DetailBreadcrumbs({
  locale,
  crumbs,
}: {
  locale: Locale;
  crumbs: { name: string; url: string }[];
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.directory" });
  // The current page is an imported title and keeps its source language.
  // P1-29: each step has 6px inline padding for its 44px target; pull the
  // trail back by that much so its first word lines up with the heading.
  return (
    <Breadcrumb
      className="-ms-1.5"
      label={t("breadcrumbs")}
      items={crumbs.map((crumb, index) =>
        index === crumbs.length - 1 ? { ...crumb, lang: "en" } : crumb,
      )}
    />
  );
}

export type KeyFact = { label: string; value: ReactNode };

export async function KeyFacts({
  locale,
  facts,
}: {
  locale: Locale;
  facts: KeyFact[];
}) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.detail.sections",
  });
  return (
    <section aria-labelledby="key-facts" className="max-w-pk-prose space-y-3">
      <h2 id="key-facts" className="text-lg font-semibold">
        {t("keyFacts")}
      </h2>
      <dl className="grid gap-x-6 gap-y-2 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm text-sm sm:grid-cols-[max-content_1fr]">
        {facts.map((fact) => (
          <div key={fact.label} className="contents">
            <dt className="font-medium text-pk-ink">{fact.label}</dt>
            <dd className="min-w-0 break-words text-pk-ink-muted">
              {fact.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function DetailSection({
  id,
  heading,
  children,
}: {
  id: string;
  heading: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="max-w-pk-prose space-y-3">
      <h2 id={id} className="text-lg font-semibold">
        {heading}
      </h2>
      {children}
    </section>
  );
}

export function StepList({ steps }: { steps: string[] }) {
  return (
    <ol className="ms-5 list-decimal space-y-2">
      {steps.map((step) => (
        <li key={step}>{step}</li>
      ))}
    </ol>
  );
}

export function FaqList({
  faqs,
}: {
  faqs: { question: string; answer: string }[];
}) {
  return (
    <div className="space-y-4">
      {faqs.map((faq) => (
        <div key={faq.question}>
          <h3 className="font-semibold">{faq.question}</h3>
          <p>{faq.answer}</p>
        </div>
      ))}
    </div>
  );
}

export function LinkList({
  links,
}: {
  links: { href: string; label: string; sourceLanguage?: boolean }[];
}) {
  return (
    <ul className="space-y-1">
      {links.map((link) => (
        <li key={link.href}>
          <Link
            prefetch={false}
            className="inline-flex min-h-11 min-w-11 items-center underline"
            href={link.href}
            {...(link.sourceLanguage ? { lang: "en", dir: "auto" } : {})}
          >
            {link.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * Save, upvote (listings only), and report actions for one item, plus the
 * post-sign-in offer to add work saved on this device.
 */
export async function DetailActions({
  locale,
  targetType,
  targetId,
  title,
  upvotes,
  copyrightLink = true,
}: {
  locale: Locale;
  targetType: FavoriteTargetType;
  targetId: string;
  title: string;
  upvotes?: number;
  /**
   * Prompt 62 P1-29: false when the page's source and license block
   * already carries the prefilled copyright link, so it appears once.
   */
  copyrightLink?: boolean;
}) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.detail.actions",
  });
  const legal = await getTranslations({ locale, namespace: "prepkit.legal" });
  return (
    <div className="flex flex-col items-start gap-3">
      <GuestSyncOffer />
      <div
        role="group"
        aria-label={t("label")}
        className="flex flex-wrap items-start gap-4"
      >
        <FavoriteToggle
          locale={locale}
          targetType={targetType}
          targetId={targetId}
          title={title}
        />
        {targetType === "listing" && upvotes !== undefined ? (
          <UpvoteButton
            locale={locale}
            listingId={targetId}
            title={title}
            initialCount={upvotes}
            initialCountLabel={t("upvote.count", { count: upvotes })}
          />
        ) : null}
      </div>
      {copyrightLink ? (
        <a
          className="inline-flex min-h-11 min-w-11 items-center text-sm underline"
          href={`${prefixLocale(legalPath("takedown"), locale)}?targetType=${targetType}&targetId=${targetId}`}
        >
          {/* The rights form and the inline report below are different
              flows, so they carry different names. */}
          {legal("ui.copyright")}
        </a>
      ) : null}
      <ReportEntry
        locale={locale}
        targetType={targetType}
        targetId={targetId}
        title={title}
      />
      {targetType === "company" ? (
        <PracticeLink
          locale={locale}
          target={{ kind: "company", id: targetId }}
        />
      ) : null}
    </div>
  );
}

export type PracticeTarget =
  | { kind: "company"; id: string }
  /** Prompt 64 P0-5: the roadmap's registry role and topic, never its title. */
  | { kind: "roadmap"; roleId: string | null; topicId: string | null };

export async function PracticeLink({
  locale,
  target,
  className = "inline-flex min-h-11 min-w-11 items-center text-pk-accent-text underline",
  children,
}: {
  locale: Locale;
  target: PracticeTarget;
  className?: string;
  /** Extra content before the label, such as an icon. */
  children?: ReactNode;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.practice" });
  const path =
    target.kind === "company"
      ? `/member/interviews?${new URLSearchParams({ company: target.id })}`
      : roadmapPracticePath(target);
  return (
    <Link className={className} href={`/${locale}${path}`}>
      {children}
      {t("title")}
    </Link>
  );
}
