"use client";

import { useEffect, useRef, useState } from "react";

import { pkButtonVariants } from "./button";
import { startRouteProgress } from "./route-progress";

/** sessionStorage keys that survive the document navigation of a submit. */
export const FACET_FOCUS_KEY = "prepkit.search.facetFocus";
export const SEARCH_ANNOUNCE_KEY = "prepkit.search.announce";

function store(key: string, value: string) {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Blocked storage only loses focus restoration and the announcement.
  }
}

/**
 * Prompt 61 P3.8: submits the facet form shortly after the last change
 * (several quick clicks become one search), then restores focus to the box
 * that was changed once the next page loads, so keyboard users keep their
 * place. A newer submit replaces an older in-flight navigation. Without
 * JavaScript the Apply button submits the same GET form.
 *
 * Prompt 62 P0-4: a box ticked before hydration is not lost. On mount the
 * form is compared with its server-rendered defaults and, when they differ,
 * submitted at once (the route progress bar shows from the submit).
 *
 * Prompt 62 P1-26: the results dim (`PendingRegion`) and the top bar starts
 * on the change itself, not only after the debounce, and the status line
 * keeps its height so "Updating results" never moves the rail. A page
 * restored from the back/forward cache drops the pending state.
 */
export function FacetFormEnhancer({
  formId,
  applyLabel,
  updatingLabel,
}: {
  formId: string;
  applyLabel: string;
  updatingLabel: string;
}) {
  const [pending, setPending] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const form = document.getElementById(formId);
    if (!(form instanceof HTMLFormElement)) return;
    try {
      const focus = window.sessionStorage.getItem(FACET_FOCUS_KEY);
      if (focus) {
        const target = document.getElementById(focus);
        if (target && form.contains(target)) {
          window.sessionStorage.removeItem(FACET_FOCUS_KEY);
          target.focus();
        }
      }
    } catch {
      // Storage blocked: focus stays where the browser put it.
    }
    const onChange = (event: Event) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || input.type !== "checkbox")
        return;
      store(FACET_FOCUS_KEY, input.id);
      store(SEARCH_ANNOUNCE_KEY, "1");
      window.clearTimeout(timer.current);
      setPending(true);
      startRouteProgress();
      timer.current = window.setTimeout(() => form.requestSubmit(), 350);
    };
    form.addEventListener("change", onChange);
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setPending(false);
    };
    window.addEventListener("pageshow", onPageShow);
    const changedEarly = Array.from(form.elements).find(
      (element): element is HTMLInputElement =>
        element instanceof HTMLInputElement &&
        element.type === "checkbox" &&
        element.checked !== element.defaultChecked,
    );
    if (changedEarly) {
      store(FACET_FOCUS_KEY, changedEarly.id);
      store(SEARCH_ANNOUNCE_KEY, "1");
      setPending(true);
      form.requestSubmit();
    }
    return () => {
      form.removeEventListener("change", onChange);
      window.removeEventListener("pageshow", onPageShow);
      window.clearTimeout(timer.current);
    };
  }, [formId]);

  return (
    <div className="flex flex-col gap-2">
      <noscript>
        <button
          type="submit"
          className={pkButtonVariants({ variant: "secondary" })}
        >
          {applyLabel}
        </button>
      </noscript>
      <p
        role="status"
        className="min-h-5 text-sm text-pk-ink-muted"
        data-pk-facets-status
      >
        {pending ? updatingLabel : ""}
      </p>
    </div>
  );
}

/**
 * Announces the new result range once after a filter or sort change, in a
 * polite live region, without moving focus.
 */
export function ResultsAnnouncer({ text }: { text: string }) {
  const [message, setMessage] = useState("");
  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(SEARCH_ANNOUNCE_KEY)) {
        window.sessionStorage.removeItem(SEARCH_ANNOUNCE_KEY);
        // A tick after mount so screen readers notice the change.
        const id = window.setTimeout(() => setMessage(text), 150);
        return () => window.clearTimeout(id);
      }
    } catch {
      // No announcement when storage is blocked.
    }
  }, [text]);
  return (
    <p role="status" aria-live="polite" className="sr-only">
      {message}
    </p>
  );
}

/** Marks a sort or page change so the next page announces its range. */
export function markSearchAnnouncement() {
  store(SEARCH_ANNOUNCE_KEY, "1");
}
