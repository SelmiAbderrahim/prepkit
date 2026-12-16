import Link from "next/link";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import identity from "@/lib/prepkit/brand-identity.json";
import { PREPKIT_BRAND_NAME } from "@/lib/prepkit/shell";
import { cn } from "@/lib/utils";

/**
 * PrepKit's stepped P. Shared geometry also drives the exported identity and
 * social cards; theme tokens supply the color. Never mirror the mark in RTL.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox={identity.viewBox}
      aria-hidden="true"
      focusable="false"
      className={cn("size-6 shrink-0", className)}
    >
      <path d={identity.path} fillRule="evenodd" className="fill-pk-accent" />
    </svg>
  );
}

export function BrandLink({
  locale,
  label,
  href = prefixLocale("/", locale),
  className,
}: {
  locale: Locale;
  label: string;
  href?: string;
  className?: string;
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      aria-label={label}
      className={cn(
        "inline-flex min-h-11 min-w-11 items-center gap-2 rounded-pk px-1 text-base font-semibold tracking-tight text-pk-ink",
        className,
      )}
    >
      <BrandMark />
      <span dir="ltr" lang="en" className="whitespace-nowrap">
        {PREPKIT_BRAND_NAME}
      </span>
    </Link>
  );
}
