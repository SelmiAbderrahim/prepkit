"use client";

import { X } from "lucide-react";
import { useEffect, useState } from "react";

import { useHydrated } from "./hydration";

const clearClass =
  "absolute end-0.5 top-1/2 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-pk text-pk-ink-muted hover:text-pk-ink";

/**
 * Prompt 62 P1-27: the × inside a search field. Before hydration (or
 * without JavaScript) it is a `nofollow` link to the same search without
 * the query, shown only when the page rendered with one. Once hydrated it
 * is a button that empties the field, tells listeners (instant results)
 * through an `input` event, and puts focus back in the field. It shows
 * whenever the field has text.
 */
export function SearchClear({
  inputId,
  href,
  label,
  initiallyVisible,
}: {
  inputId: string;
  /** The same search without the query; null when there is none to link. */
  href: string | null;
  /** Accessible name, e.g. "Clear search". */
  label: string;
  /** The field was rendered with a value. */
  initiallyVisible: boolean;
}) {
  const hydrated = useHydrated();
  const [hasValue, setHasValue] = useState(initiallyVisible);

  useEffect(() => {
    const input = document.getElementById(inputId);
    if (!(input instanceof HTMLInputElement)) return;
    setHasValue(input.value.length > 0);
    const sync = () => setHasValue(input.value.length > 0);
    input.addEventListener("input", sync);
    return () => input.removeEventListener("input", sync);
  }, [inputId]);

  if (!hydrated)
    return initiallyVisible && href ? (
      <a
        href={href}
        rel="nofollow"
        aria-label={label}
        className={clearClass}
        data-pk-search-clear="link"
      >
        <X aria-hidden className="size-4" />
      </a>
    ) : null;

  if (!hasValue) return null;
  return (
    <button
      type="button"
      aria-label={label}
      aria-controls={inputId}
      className={clearClass}
      data-pk-search-clear="button"
      onClick={() => {
        const input = document.getElementById(inputId);
        if (!(input instanceof HTMLInputElement)) return;
        input.value = "";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        setHasValue(false);
        input.focus();
      }}
    >
      <X aria-hidden className="size-4" />
    </button>
  );
}
