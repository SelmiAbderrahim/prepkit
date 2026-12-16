"use client";

import { type MouseEvent, type ReactNode, useEffect, useState } from "react";

import { cn } from "@/lib/utils";

export type SavedTab = {
  /** `all` or a saved-item kind; also the `?type=` value (none for `all`). */
  id: string;
  href: string;
  label: string;
  count: number;
};

const tabClass =
  "inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-pk border px-3 text-sm";

/** The `?type=` value of a URL, or `all`, limited to the known tab ids. */
function tabFromUrl(href: string, ids: readonly string[]): string {
  const type = new URL(href, "https://prepkit.invalid").searchParams.get(
    "type",
  );
  return type && ids.includes(type) ? type : "all";
}

/**
 * Prompt 62 P2-3: the Saved filter tabs. The server renders every panel,
 * with only the requested one visible, and each tab is a plain link to its
 * filtered URL, so the page works before (and without) JavaScript. Once
 * hydrated, a plain click switches the visible panel at once and records
 * the URL with `history.pushState` (Next keeps its router in step), and
 * Back/Forward switch panels the same way. Modified clicks keep their
 * browser meaning (new tab, new window).
 */
export function SavedTabs({
  label,
  tabs,
  initial,
  panels,
}: {
  label: string;
  tabs: SavedTab[];
  initial: string;
  panels: Record<string, ReactNode>;
}) {
  const [active, setActive] = useState(initial);
  const ids = tabs.map((tab) => tab.id);
  const key = ids.join(",");

  useEffect(() => {
    const known = key.split(",");
    const onPop = () => setActive(tabFromUrl(window.location.href, known));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [key]);

  const open = (event: MouseEvent<HTMLAnchorElement>, tab: SavedTab) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    if (tab.id === active) return;
    setActive(tab.id);
    window.history.pushState(null, "", tab.href);
  };

  return (
    <>
      <nav aria-label={label}>
        <ul className="flex flex-wrap gap-2">
          {tabs.map((tab) => {
            const current = tab.id === active;
            return (
              <li key={tab.id}>
                {/* A plain anchor: same-route Link navigations can stall
                    (prompt 61), and this one must work without JS. */}
                <a
                  href={tab.href}
                  onClick={(event) => open(event, tab)}
                  aria-current={current ? "page" : undefined}
                  data-saved-tab={tab.id}
                  className={cn(
                    tabClass,
                    current
                      ? "border-pk-accent bg-pk-accent-soft font-medium text-pk-accent-text"
                      : "border-pk-line bg-pk-surface text-pk-ink hover:border-pk-line-strong",
                  )}
                >
                  {tab.label}
                  <span className="text-pk-ink-muted">{tab.count}</span>
                </a>
              </li>
            );
          })}
        </ul>
      </nav>
      {tabs.map((tab) => (
        // `hidden` sits on a plain wrapper: a display utility on the same
        // element would override it.
        <div key={tab.id} data-saved-panel={tab.id} hidden={tab.id !== active}>
          <div className="flex flex-col gap-5">{panels[tab.id]}</div>
        </div>
      ))}
    </>
  );
}
