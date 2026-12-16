"use client";

import { useTranslations } from "next-intl";
import {
  type ComponentType,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import type { InstantSearchResultsProps } from "./instant-search-results";

/** Same scheme as `instantOptionId` in the lazily loaded results chunk. */
const optionId = (listboxId: string, index: number) =>
  `${listboxId}-option-${index}`;

/** The server-rendered GET form submits through native browser navigation. */
export function InstantSearch({
  children,
  prefill = false,
}: {
  children: ReactNode;
  /** Show results for the field's initial value (the command palette). */
  prefill?: boolean;
}) {
  const t = useTranslations("prepkit.search");
  const boundary = useTranslations("prepkit.shell.boundary");
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  // Prompt 61 P4.4: a prefilled query (the current search) shows its
  // results as soon as the palette opens, not only after typing. Prompt 62
  // P0-4: text typed into the server-rendered field before this leaf
  // hydrated (value differs from the server's) is adopted the same way.
  useEffect(() => {
    const input =
      root.current?.querySelector<HTMLInputElement>("input[name='q']");
    if (!input?.value) return;
    if (prefill || input.value !== input.defaultValue)
      setQuery(input.value.slice(0, 160));
  }, [prefill]);
  // True from a valid submit until the next page (or a bfcache restore).
  const [submitting, setSubmitting] = useState(false);
  useEffect(() => {
    const reset = () => setSubmitting(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);
  const [debounced, setDebounced] = useState("");
  const [Results, setResults] =
    useState<ComponentType<InstantSearchResultsProps> | null>(null);
  const listboxId = `${useId().replace(/:/g, "")}-listbox`;
  const [optionCount, setOptionCount] = useState(0);
  const [active, setActive] = useState(-1);
  const onOptions = useCallback((count: number) => {
    setOptionCount(count);
    setActive(-1);
  }, []);
  const [loadState, setLoadState] = useState<
    "idle" | "loading" | "error" | "ready"
  >("idle");
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);
  const showResults = debounced.length >= 2 && debounced === query.trim();
  const expanded = showResults && Boolean(Results) && optionCount > 0;
  // Prompt 62 P1-27: the server-rendered field becomes an ARIA combobox
  // once this leaf runs; without JavaScript it stays a plain search field.
  useEffect(() => {
    const input =
      root.current?.querySelector<HTMLInputElement>("input[name='q']");
    if (!input) return;
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-controls", listboxId);
    input.setAttribute("aria-expanded", String(expanded));
    if (expanded && active >= 0)
      input.setAttribute("aria-activedescendant", optionId(listboxId, active));
    else input.removeAttribute("aria-activedescendant");
  }, [expanded, active, listboxId]);
  useEffect(() => {
    if (!showResults || loadState !== "idle") return;
    setLoadState("loading");
    // Keep the native form usable if an offline connection interrupts the
    // chunk request. A retry starts a fresh import instead of caching failure.
    void import("./instant-search-results").then(
      (module) => {
        setResults(() => module.default);
        setLoadState("ready");
      },
      () => setLoadState("error"),
    );
  }, [showResults, loadState]);
  return (
    <div
      ref={root}
      className="group/pk-search"
      aria-busy={submitting || undefined}
      onSubmit={(event) => {
        const form = event.target;
        if (form instanceof HTMLFormElement && form.checkValidity())
          setSubmitting(true);
      }}
      onInput={(event) => {
        const target = event.target;
        if (target instanceof HTMLInputElement && target.name === "q") {
          setQuery(target.value.slice(0, 160));
          setActive(-1);
        }
      }}
      onKeyDown={(event) => {
        const target = event.target;
        if (!(target instanceof HTMLInputElement) || target.name !== "q")
          return;
        if (event.nativeEvent.isComposing || !expanded) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const step = event.key === "ArrowDown" ? 1 : -1;
          // Wraps through "none" (-1), so the field's own text is reachable.
          setActive((current) => {
            const next = current + step;
            if (next >= optionCount) return -1;
            if (next < -1) return optionCount - 1;
            return next;
          });
        } else if (event.key === "Enter" && active >= 0) {
          const option = document.getElementById(optionId(listboxId, active));
          if (!option) return;
          event.preventDefault();
          option.click();
        }
      }}
    >
      {children}
      {showResults ? (
        Results ? (
          <Results
            query={debounced}
            listboxId={listboxId}
            activeIndex={active}
            onOptions={onOptions}
          />
        ) : loadState === "error" ? (
          <div>
            <p role="status">{t("errorTitle")}</p>
            <button
              type="button"
              className="inline-flex min-h-11 min-w-11 items-center underline"
              onClick={() => setLoadState("idle")}
            >
              {t("retry")}
            </button>
          </div>
        ) : (
          <p role="status">{boundary("loading")}</p>
        )
      ) : null}
    </div>
  );
}
