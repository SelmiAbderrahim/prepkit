import { type VariantProps, cva } from "class-variance-authority";
import type * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Tag / badge. Tone is never the only signal: callers always pass visible
 * text, and status tones may add an icon that repeats the meaning.
 */
export const pkTagVariants = cva("pk-tag", {
  // Prompt 70 P1-1: the rules are `.pk-tag*` in globals.css.
  variants: {
    tone: {
      neutral: "pk-tag-neutral",
      accent: "pk-tag-accent",
      success: "pk-tag-success",
      warning: "pk-tag-warning",
      danger: "pk-tag-danger",
      info: "pk-tag-info",
    },
  },
  defaultVariants: { tone: "neutral" },
});

export type PkTagTone = NonNullable<VariantProps<typeof pkTagVariants>["tone"]>;

export function PkTag({
  tone,
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: PkTagTone }) {
  return (
    <span className={cn(pkTagVariants({ tone }), className)} {...props}>
      <span className="truncate">{children}</span>
    </span>
  );
}

export function PkTagWithIcon({
  tone,
  icon,
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & {
  tone?: PkTagTone;
  icon: React.ReactNode;
}) {
  return (
    <span className={cn(pkTagVariants({ tone }), className)} {...props}>
      <span aria-hidden>{icon}</span>
      <span className="truncate">{children}</span>
    </span>
  );
}

/**
 * Status pill for page headers: sunken, hairline border, fully rounded,
 * small leading icon, short text.
 */
export const pkStatusPillClass =
  "inline-flex min-h-11 items-center gap-2 rounded-full border border-pk-line bg-pk-sunken px-3 text-xs font-medium text-pk-ink [&_svg]:size-4 [&_svg]:shrink-0";
