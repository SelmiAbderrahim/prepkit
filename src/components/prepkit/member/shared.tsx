import Link from "next/link";

import { pkButtonVariants } from "@/components/prepkit/button";
import { StatePanel } from "@/components/prepkit/state-panel";
import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { validIsoDate } from "@/lib/prepkit/member-area";
import { PREPKIT_PATHS } from "@/lib/prepkit/navigation";
import type { FavoriteTargetType } from "@/lib/prepkit/roadmaps";

/**
 * Public detail URL for a saved item (prompt 33 routes). A saved company
 * without a published company page links to its entry on the AI-policy
 * index instead (prompt 61 P4.3); pass `companyPages` to enable that.
 */
export function savedItemHref(
  locale: Locale,
  targetType: FavoriteTargetType,
  slug: string,
  companyPages?: ReadonlySet<string> | null,
): string {
  if (targetType === "company" && companyPages && !companyPages.has(slug))
    return prefixLocale(
      `${PREPKIT_PATHS.companyPolicies}#${companyAnchor(slug)}`,
      locale,
    );
  const base = {
    listing: "/listings",
    company: "/companies",
    question: "/questions",
    roadmap: "/roadmaps",
  }[targetType];
  return prefixLocale(`${base}/${encodeURIComponent(slug)}`, locale);
}

/** Fragment id of a company's entry on the AI-policy index. */
export function companyAnchor(slug: string): string {
  return `company-${slug}`;
}

export function formatMemberDate(
  locale: Locale,
  iso: string | null,
): string | null {
  const date = validIsoDate(iso);
  return date
    ? new Intl.DateTimeFormat(locale, {
        dateStyle: "long",
        timeZone: "UTC",
      }).format(date)
    : null;
}

/** Run a server read; any failure becomes `null` for an explicit error state. */
export async function attempt<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch {
    return null;
  }
}

/**
 * A text link that stands on its own line (prompt 62 P2-2). It is a block
 * whose 44px touch target comes from its own padding (12px above and
 * below a 20px line), not from an inline box stretched with `min-h-11`.
 */
export const memberLinkClass =
  "block w-fit min-w-11 py-3 text-sm font-medium leading-5 text-pk-accent-text underline underline-offset-4 hover:no-underline";

/** A section whose server read failed: say so and offer a reload. */
export function SectionError({
  title,
  body,
  retryLabel,
  retryHref,
  headingLevel = 3,
}: {
  title: string;
  body?: string;
  retryLabel: string;
  retryHref: string;
  headingLevel?: 2 | 3;
}) {
  return (
    <StatePanel
      kind="error"
      headingLevel={headingLevel}
      title={title}
      body={body}
      primaryAction={
        <Link
          href={retryHref}
          className={pkButtonVariants({ variant: "secondary" })}
        >
          {retryLabel}
        </Link>
      }
    />
  );
}
