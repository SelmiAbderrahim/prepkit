"use client";

import { SlidersHorizontal, X } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import * as React from "react";

import { guideTarget } from "@/lib/prepkit/guide/entry";

import { pkButtonVariants } from "./button";

/**
 * Prompt 70 P1-1: one facet rail for every viewport. The rail used to be
 * rendered twice, once in the desktop aside and once inside the phone
 * sheet, so the page carried it twice in its HTML and RSC payload. Here the
 * server-rendered rail is the panel's only child:
 *
 * - from `lg` it is the static sidebar;
 * - below `lg` it is a bottom sheet `FilterTrigger` opens as a modal dialog
 *   (focus moves in, Tab stays inside, Escape and the close button return
 *   focus to the trigger, choosing a filter navigates and closes it);
 * - without JavaScript the trigger is a link to `#<id>` and the panel opens
 *   with `:target`, so every facet stays reachable.
 */
const EVENT = "pk-filter-panel";
type PanelEvent = CustomEvent<{ id: string; open: boolean }>;
const announce = (id: string, open: boolean) =>
  window.dispatchEvent(
    new CustomEvent(EVENT, { detail: { id, open } }) as PanelEvent,
  );

/** The phone-size "Filters" button; it opens the panel with the same `id`. */
export function FilterTrigger({
  id,
  label,
  guide = false,
}: {
  id: string;
  label: string;
  /** Prompt 71 P7.3: the search page's trigger is the "Find a resource" guide's opener. */
  guide?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    const onEvent = (event: Event) => {
      const { detail } = event as PanelEvent;
      if (detail.id === id) setOpen(detail.open);
    };
    window.addEventListener(EVENT, onEvent);
    return () => window.removeEventListener(EVENT, onEvent);
  }, [id]);
  return (
    <a
      href={`#${id}`}
      role="button"
      aria-expanded={open}
      aria-controls={id}
      onClick={(event) => {
        event.preventDefault();
        announce(id, true);
      }}
      className={pkButtonVariants({
        variant: "secondary",
        className: "lg:hidden",
      })}
      data-pk-filter-trigger={id}
      {...(guide ? guideTarget("search.filters-open") : {})}
    >
      <SlidersHorizontal aria-hidden />
      {label}
    </a>
  );
}

export function FilterPanel({
  id,
  title,
  description,
  closeLabel,
  children,
}: {
  id: string;
  title: string;
  description: string;
  closeLabel: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  const panel = React.useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const search = useSearchParams();
  const location = `${pathname}?${search.toString()}`;
  const previous = React.useRef(location);
  const titleId = `${id}-title`;
  const descriptionId = `${id}-description`;

  const close = React.useCallback(() => {
    setOpen(false);
    announce(id, false);
    document
      .querySelector<HTMLElement>(`[data-pk-filter-trigger="${id}"]`)
      ?.focus();
  }, [id]);

  React.useEffect(() => {
    const onEvent = (event: Event) => {
      const { detail } = event as PanelEvent;
      if (detail.id === id && detail.open) setOpen(true);
    };
    window.addEventListener(EVENT, onEvent);
    return () => window.removeEventListener(EVENT, onEvent);
  }, [id]);

  React.useEffect(() => {
    if (previous.current !== location) {
      previous.current = location;
      setOpen(false);
      announce(id, false);
    }
  }, [location, id]);

  React.useEffect(() => {
    if (!open) return;
    const node = panel.current;
    const focusable = () =>
      Array.from(
        node?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select, textarea, summary, [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((element) => element.getClientRects().length > 0);
    focusable()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close]);

  return (
    <>
      {open ? (
        // biome-ignore lint/a11y/useKeyWithClickEvents: a pointer-only backdrop; Escape and the close control handle the keyboard.
        <div
          aria-hidden
          className="fixed inset-0 z-40 bg-pk-ink/40 lg:hidden"
          onClick={close}
          data-pk-filter-overlay
        />
      ) : null}
      <div
        id={id}
        ref={panel}
        role={open ? "dialog" : undefined}
        aria-modal={open ? true : undefined}
        aria-labelledby={open ? titleId : undefined}
        aria-describedby={open ? descriptionId : undefined}
        data-open={open ? "" : undefined}
        className="pk-filter-panel"
        data-pk-filter-panel
      >
        <div className="mb-4 flex items-center justify-between gap-3 lg:hidden">
          <h2 id={titleId} className="text-lg font-semibold text-pk-ink">
            {title}
          </h2>
          {/* biome-ignore lint/a11y/useValidAnchor: without JavaScript the panel opens by :target, and href="#" is what closes it. */}
          <a
            href="#"
            role="button"
            aria-label={closeLabel}
            onClick={(event) => {
              event.preventDefault();
              close();
            }}
            className={pkButtonVariants({ variant: "ghost", size: "icon" })}
          >
            <X aria-hidden />
          </a>
        </div>
        <p id={descriptionId} className="sr-only">
          {description}
        </p>
        {children}
      </div>
    </>
  );
}
