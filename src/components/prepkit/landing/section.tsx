import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** The landing grid: 76rem centered, 16px gutters on phones. */
export const LANDING_CONTAINER = "mx-auto w-full max-w-pk-wide px-4 sm:px-6";

/**
 * One landing section: a labelled region with one `h2`, an optional short
 * lede and a focal block. Sections share one vertical rhythm (40px on
 * phones, 64px from `lg`) and the same full-width container, so no section
 * leaves half the viewport empty.
 */
export function LandingSection({
  id,
  title,
  lede,
  children,
  className,
  align = "start",
}: {
  id: string;
  eyebrow?: string;
  title: string;
  lede?: ReactNode;
  children: ReactNode;
  className?: string;
  align?: "start" | "center";
}) {
  const headingId = `${id}-heading`;
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn("scroll-mt-24 py-10 lg:py-16", className)}
    >
      <div className={LANDING_CONTAINER}>
        <div
          className={cn(
            "max-w-2xl",
            align === "center" && "mx-auto text-center",
          )}
        >
          <h2
            id={headingId}
            className="pk-display text-3xl text-pk-ink sm:text-4xl lg:text-5xl"
          >
            {title}
          </h2>
          {lede ? (
            <div className="mt-4 text-pretty text-base leading-relaxed text-pk-ink-muted sm:text-lg">
              {lede}
            </div>
          ) : null}
        </div>
        <div className="mt-6 sm:mt-8">{children}</div>
      </div>
    </section>
  );
}
