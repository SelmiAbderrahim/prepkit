import type * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Top-of-page pattern shared by every page: a 24px title, a one-line muted
 * subtitle, an optional status pill or actions on the end side, and an
 * optional secondary text link underneath.
 */
export function ShellPageHeader({
  title,
  description,
  actions,
  link,
  eyebrow,
  className,
  titleProps,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** Secondary text link below the subtitle. */
  link?: React.ReactNode;
  /** Small context line above the title (breadcrumb, kind). */
  eyebrow?: React.ReactNode;
  className?: string;
  titleProps?: React.HTMLAttributes<HTMLHeadingElement>;
}) {
  return (
    <header className={cn("mb-6 flex flex-col gap-3 sm:mb-8", className)}>
      {eyebrow ? (
        <div className="text-sm text-pk-ink-muted">{eyebrow}</div>
      ) : null}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <h1
            {...titleProps}
            className={cn(
              "break-words text-2xl font-semibold leading-tight tracking-tight text-pk-ink",
              titleProps?.className,
            )}
          >
            {title}
          </h1>
          {description ? (
            <p className="max-w-pk-prose text-base text-pk-ink-muted">
              {description}
            </p>
          ) : null}
        </div>
        {actions ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {actions}
          </div>
        ) : null}
      </div>
      {link ? <div className="text-sm">{link}</div> : null}
    </header>
  );
}

/** Accent text link with underline and visible hover (secondary action). */
export const pkTextLinkClass =
  "inline-flex min-h-11 items-center font-medium text-pk-accent-text underline underline-offset-4 transition-colors duration-150 hover:text-pk-accent-hover hover:no-underline motion-reduce:transition-none";
