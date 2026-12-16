import { CheckCircle2, Circle, CircleDot } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type * as React from "react";

import type { Locale } from "@/lib/i18n/config";
import { cn } from "@/lib/utils";

export type ChecklistItemState = "done" | "inProgress" | "notStarted";

export type ChecklistItem = {
  id: string;
  label: string;
  state: ChecklistItemState;
  href?: string;
  /** Optional interactive leaf (e.g. a toggle) owned by the caller. */
  control?: React.ReactNode;
};

const ICON: Record<ChecklistItemState, React.ReactNode> = {
  done: <CheckCircle2 className="text-pk-success" />,
  inProgress: <CircleDot className="text-pk-info" />,
  notStarted: <Circle className="text-pk-ink-muted" />,
};

/**
 * Roadmap progress checklist. State is shown by icon and by visible text,
 * never by color alone; the summary uses a native `<progress>` element.
 * Toggling progress is a client leaf supplied through `control`.
 */
export async function ProgressChecklist({
  locale,
  title,
  items,
  headingLevel = 2,
  className,
}: {
  locale: Locale;
  title: string;
  items: ChecklistItem[];
  headingLevel?: 2 | 3;
  className?: string;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.ui.progress" });
  const Heading = `h${headingLevel}` as "h2" | "h3";
  const done = items.filter((item) => item.state === "done").length;
  const headingId = `checklist-${items[0]?.id ?? "empty"}`;
  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        "flex flex-col gap-4 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm sm:p-6",
        className,
      )}
    >
      <div className="flex flex-col gap-2">
        <Heading id={headingId} className="text-base font-semibold text-pk-ink">
          {title}
        </Heading>
        <p className="text-sm text-pk-ink-muted">
          {t("summary", { done, total: items.length })}
        </p>
        <progress
          className="h-2 w-full overflow-hidden rounded-full [&::-moz-progress-bar]:bg-pk-accent [&::-webkit-progress-bar]:bg-pk-sunken [&::-webkit-progress-value]:bg-pk-accent"
          max={Math.max(items.length, 1)}
          value={done}
          aria-label={t("summary", { done, total: items.length })}
        />
      </div>
      <ol className="flex flex-col divide-y divide-pk-line">
        {items.map((item) => (
          <li
            key={item.id}
            className="flex min-h-11 items-center gap-3 py-2 text-sm"
          >
            <span aria-hidden className="shrink-0 [&_svg]:size-5">
              {ICON[item.state]}
            </span>
            <span className="min-w-0 flex-1 text-pk-ink">
              {item.href ? (
                <a
                  href={item.href}
                  className="inline-flex min-h-11 min-w-11 items-center underline-offset-4 hover:underline"
                >
                  {item.label}
                </a>
              ) : (
                item.label
              )}
              <span className="sr-only"> ({t(`state.${item.state}`)})</span>
            </span>
            <span
              aria-hidden
              className="hidden shrink-0 text-xs text-pk-ink-muted sm:inline"
            >
              {t(`state.${item.state}`)}
            </span>
            {item.control}
          </li>
        ))}
      </ol>
    </section>
  );
}
