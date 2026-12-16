"use client";

// Prompt 71 P7.4: the member overview's way into "Guide me". Without JavaScript it is a link to the help pages; with
// it, a press opens the list of guides (the launcher's own picker).
import { requestGuidePicker } from "@/lib/prepkit/guide/bridge";

export function GuideOverviewLink({
  href,
  label,
}: {
  href: string;
  label: string;
}) {
  return (
    <a
      href={href}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        event.preventDefault();
        requestGuidePicker();
      }}
      className="inline-flex min-h-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
      aria-haspopup="dialog"
      data-guide-overview
    >
      {label}
    </a>
  );
}
