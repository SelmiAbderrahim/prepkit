"use client";

import { ExternalAnchor } from "@/components/prepkit/external-link";
import { PkTag } from "@/components/prepkit/tag";
import { withLatinDigits } from "@/lib/i18n/numbering";
import type { PracticeCompany } from "@/lib/prepkit/interview-ui";
import { cn } from "@/lib/utils";
import { ShieldAlert } from "lucide-react";
import { useTranslations } from "next-intl";

/** The reviewed status, or `unknown` while stale or unverified. */
export function practicePolicyStatus(company: PracticeCompany) {
  return company.policyStale || company.verificationStatus === "unverified"
    ? "unknown"
    : company.allowsAI;
}

/** A dated label in the reader's locale (UTC calendar date), or null. */
export function formatPolicyDate(
  locale: string,
  iso: string | null | undefined,
): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  // Latin digits in every engine (see withLatinDigits).
  return new Intl.DateTimeFormat(withLatinDigits(locale), {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(date);
}

function safeSource(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:"
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

/**
 * Prompt 62 P1-9: the company AI-use policy where the member chooses the
 * company (inline under Target company), and as a compact line on Review.
 * Both keep the status, the linked source with its labelled source date
 * ("Policy source · Source dated 22 Apr 2026", formatted with Intl in the
 * reader's locale), the last-checked date when known, and the recruiter
 * reminder. Unknown stays unknown.
 */
export function PracticePolicy({
  company,
  locale,
  compact = false,
  className,
}: {
  company: PracticeCompany;
  locale: string;
  compact?: boolean;
  className?: string;
}) {
  const t = useTranslations("prepkit.practice");
  const i = useTranslations("prepkit.interview");
  const c = useTranslations("prepkit.companies");
  const ui = useTranslations("prepkit.ui");
  const status = practicePolicyStatus(company);
  const source = safeSource(company.policySourceUrl);
  const dated = formatPolicyDate(locale, company.sourcePublishedAt);
  const checked = formatPolicyDate(locale, company.verifiedAt);
  const meta = (
    <span className="text-pk-ink-muted" data-practice-policy-meta>
      {source ? (
        <ExternalAnchor
          href={source}
          newTabLabel={ui("externalLink.newTab")}
          className="min-h-11 font-medium text-pk-accent-text underline underline-offset-2 hover:no-underline"
        >
          {t("source")}
        </ExternalAnchor>
      ) : null}
      {source ? " · " : null}
      {dated
        ? ui("aiPolicy.sourceDate", { date: dated })
        : ui("aiPolicy.noSourceDate")}
      {checked ? (
        <>
          {" · "}
          {ui("aiPolicy.lastChecked", { date: checked })}
        </>
      ) : null}
    </span>
  );
  const tag = (
    <PkTag tone={status === "unknown" ? "warning" : "neutral"}>
      {c(`allowsAI.${status}`)}
    </PkTag>
  );
  if (compact)
    return (
      <span
        className={cn("block space-y-1 text-sm", className)}
        data-practice-policy="compact"
      >
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium">{t("policy")}:</span>
          {tag}
          {meta}
        </span>
        <span className="block text-pk-ink-muted">{i("recruiterNotice")}</span>
      </span>
    );
  return (
    <section
      aria-labelledby="practice-policy-title"
      className={cn(
        "min-w-0 space-y-2 rounded-pk-lg border border-pk-line bg-pk-sunken p-4 text-sm",
        className,
      )}
      data-practice-policy="inline"
    >
      <h4
        id="practice-policy-title"
        className="flex items-center gap-2 font-semibold text-pk-ink"
      >
        <ShieldAlert aria-hidden className="size-4 shrink-0" />
        <span className="min-w-0">
          <bdi>{company.name}</bdi>: {t("policy")}
        </span>
      </h4>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {tag}
        {meta}
      </p>
      {company.policyStale ? (
        <p className="font-medium text-pk-warning">{c("policy.stale")}</p>
      ) : null}
      <p className="text-pk-ink">{i("recruiterNotice")}</p>
    </section>
  );
}
