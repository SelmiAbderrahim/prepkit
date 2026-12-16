import type * as React from "react";

import { cn } from "@/lib/utils";

/** White surface, hairline border, 12px radius, generous padding. */
export const pkCardClass =
  "rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm sm:p-6";

/** Hover treatment for a card that is itself a link or button. */
export const pkCardInteractiveClass =
  "transition-colors duration-150 ease-out hover:border-pk-line-strong hover:bg-pk-raised motion-reduce:transition-none";

export function PkCard({
  as: Comp = "div",
  className,
  ...props
}: React.HTMLAttributes<HTMLElement> & {
  as?: "div" | "section" | "article" | "aside" | "li";
}) {
  return <Comp className={cn(pkCardClass, className)} {...props} />;
}

/** Section title row: 18px heading, optional one-line help and action. */
export function PkSectionHeader({
  title,
  description,
  action,
  as: Heading = "h2",
  id,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  as?: "h2" | "h3";
  id?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-2",
        className,
      )}
    >
      <div className="flex min-w-0 flex-col gap-1">
        <Heading id={id} className="text-lg font-semibold text-pk-ink">
          {title}
        </Heading>
        {description ? (
          <p className="text-sm text-pk-ink-muted">{description}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
