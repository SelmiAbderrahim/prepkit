import { ExternalLink } from "lucide-react";
import type { AnchorHTMLAttributes, ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Shared external-link treatment (prompt 62 SF.13): an icon that is hidden
 * from assistive technology plus localized screen-reader text, so every link
 * or button that leaves PrepKit in a new tab says so the same way. Pass
 * `prepkit.ui.externalLink.newTab` as `label`.
 */
export function NewTabMark({
  label,
  className,
}: {
  label: string;
  className?: string;
}) {
  return (
    <>
      <ExternalLink
        aria-hidden
        className={cn("size-3.5 shrink-0", className)}
      />
      <span className="sr-only"> {label}</span>
    </>
  );
}

/** An `<a>` that opens in a new tab without leaking `window.opener`. */
export function ExternalAnchor({
  newTabLabel,
  children,
  className,
  ...props
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "target" | "rel"> & {
  href: string;
  newTabLabel: string;
  children: ReactNode;
}) {
  return (
    <a
      {...props}
      target="_blank"
      rel="noopener noreferrer"
      className={cn("inline-flex items-center gap-1", className)}
    >
      {children}
      <NewTabMark label={newTabLabel} />
    </a>
  );
}
