import type { ReactNode } from "react";

import { LANDING_CONTAINER } from "./section";

/** Public page header: the shared 24px title and one line of support. */
export function PageIntro({
  title,
  lede,
  children,
}: {
  title: string;
  lede?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header>
      <div className={`${LANDING_CONTAINER} pb-2 pt-8 sm:pt-10`}>
        <h1 className="break-words text-2xl font-semibold leading-tight tracking-tight text-pk-ink">
          {title}
        </h1>
        {lede ? (
          <p className="mt-1 max-w-pk-prose text-pretty text-base text-pk-ink-muted">
            {lede}
          </p>
        ) : null}
        {children}
      </div>
    </header>
  );
}
