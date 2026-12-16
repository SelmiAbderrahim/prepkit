"use client";

import {
  type KeyboardEvent,
  type ReactNode,
  useId,
  useRef,
  useState,
} from "react";

import { cn } from "@/lib/utils";

/**
 * Accessible tabs (WAI-ARIA tabs pattern, automatic activation). Every
 * panel is rendered by the server and kept in the HTML, with inactive
 * panels `hidden`, so crawlers and no-JS readers get all the content and
 * hydration never changes the layout of the active panel.
 */
export function LandingTabs({
  label,
  tabs,
  panels,
  className,
  listClassName,
}: {
  label: string;
  tabs: readonly { id: string; label: ReactNode }[];
  panels: readonly ReactNode[];
  className?: string;
  listClassName?: string;
}) {
  const base = useId();
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const focus = (index: number) => {
    const next = (index + tabs.length) % tabs.length;
    setActive(next);
    refs.current[next]?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const forward = rtl ? "ArrowLeft" : "ArrowRight";
    const back = rtl ? "ArrowRight" : "ArrowLeft";
    if (event.key === forward) focus(active + 1);
    else if (event.key === back) focus(active - 1);
    else if (event.key === "Home") focus(0);
    else if (event.key === "End") focus(tabs.length - 1);
    else return;
    event.preventDefault();
  };

  return (
    <div className={className}>
      <div
        role="tablist"
        aria-label={label}
        className={cn(
          "inline-flex max-w-full flex-wrap gap-1 rounded-pk-lg border border-pk-line bg-pk-sunken p-1",
          listClassName,
        )}
      >
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="button"
            role="tab"
            id={`${base}-tab-${tab.id}`}
            aria-selected={index === active}
            aria-controls={`${base}-panel-${tab.id}`}
            tabIndex={index === active ? 0 : -1}
            onClick={() => setActive(index)}
            onKeyDown={onKeyDown}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-pk px-4 text-sm font-medium transition-colors motion-reduce:transition-none",
              index === active
                ? "bg-pk-raised text-pk-ink shadow-pk-sm"
                : "text-pk-ink-muted hover:text-pk-ink",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {panels.map((panel, index) => (
        <div
          key={tabs[index]?.id ?? index}
          role="tabpanel"
          id={`${base}-panel-${tabs[index]?.id}`}
          aria-labelledby={`${base}-tab-${tabs[index]?.id}`}
          hidden={index !== active}
          className="mt-6 focus-visible:outline-none"
        >
          {panel}
        </div>
      ))}
    </div>
  );
}
