"use client";

import { PkDisclosure } from "@/components/prepkit/choice";
import { pkControlClass } from "@/components/prepkit/field";
import {
  type InterviewModelOption,
  RECOMMENDED_INTERVIEW_MODELS,
  interviewModel,
} from "@/lib/prepkit/interview";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  type KeyboardEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { formatUsdPerMillion } from "./cost-estimate";

/** Model ids only. Provider credentials never use browser storage. */
export const REMEMBERED_MODEL_STORAGE = "prepkit.practice.model.v1";

export function readRememberedModel(): string | null {
  try {
    const value = window.localStorage.getItem(REMEMBERED_MODEL_STORAGE);
    return value && interviewModel.safeParse(value).success ? value : null;
  } catch {
    return null;
  }
}
export function rememberModel(id: string): void {
  if (!interviewModel.safeParse(id).success) return;
  try {
    window.localStorage.setItem(REMEMBERED_MODEL_STORAGE, id);
  } catch {
    // Storage can be blocked; the choice then lasts for this page only.
  }
}

/**
 * P2.6: remembered id while still eligible, else the highest-ranked available
 * recommendation, else the first eligible model.
 */
export function defaultInterviewModel(
  options: InterviewModelOption[],
  remembered: string | null,
): string {
  if (remembered && options.some((option) => option.id === remembered))
    return remembered;
  const recommended = options
    .filter((option) => option.recommended)
    .sort((left, right) => (left.rank ?? 99) - (right.rank ?? 99))[0];
  return recommended?.id ?? options[0]?.id ?? "";
}

const RECOMMENDATIONS_VERIFIED_ON = RECOMMENDED_INTERVIEW_MODELS.map(
  (item) => item.verifiedOn,
).sort()[0];

/** Left-to-right isolate for a model id inside translated prose. */
function isolate(id: string): string {
  return `\u2066${id}\u2069`;
}

export type ModelCatalogStatus = "idle" | "loading" | "error" | "ready";

function matches(option: InterviewModelOption, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const haystack = `${option.label} ${option.id}`.toLowerCase();
  return words.every((word) => haystack.includes(word));
}

/**
 * WAI-ARIA 1.2 editable combobox with a grouped listbox popup. Focus stays on
 * the input; the active option is conveyed with aria-activedescendant.
 */
export function ModelCombobox({
  value,
  onChange,
  options,
  status,
  stale = false,
  onRequestOptions,
  onRetry,
  disabled = false,
  locale,
}: {
  value: string;
  onChange: (id: string) => void;
  options: InterviewModelOption[] | undefined;
  status: ModelCatalogStatus;
  stale?: boolean;
  onRequestOptions: () => void;
  onRetry: () => void;
  disabled?: boolean;
  locale: string;
}) {
  const t = useTranslations("prepkit.practice.models");
  const practice = useTranslations("prepkit.practice");
  const base = useId().replace(/:/g, "");
  const inputId = `${base}-input`;
  const listId = `${base}-list`;
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // P1-14: the selected model's name stays visible until the member types.
  const [typed, setTyped] = useState(false);
  const [active, setActive] = useState(-1);
  const [notice, setNotice] = useState<{
    previous: string;
    next: string;
  } | null>(null);
  // Labels survive a refetch error, so the selection keeps its name.
  const labels = useRef(new Map<string, string>());
  for (const option of options ?? [])
    labels.current.set(option.id, option.label);
  const selectedLabel = value ? (labels.current.get(value) ?? value) : "";

  // Lazy: the catalog loads when the page is idle or the member reaches it.
  const request = useRef(onRequestOptions);
  request.current = onRequestOptions;
  useEffect(() => {
    const fire = () => request.current();
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(fire, { timeout: 3000 });
      return () => window.cancelIdleCallback(handle);
    }
    const handle = window.setTimeout(fire, 1500);
    return () => window.clearTimeout(handle);
  }, []);

  // Restore a remembered id before the catalog arrives; it is checked below.
  const restored = useRef(false);
  const change = useRef(onChange);
  change.current = onChange;
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const remembered = readRememberedModel();
    if (!value && remembered) change.current(remembered);
  }, [value]);

  // Retired or unavailable selections fall back explicitly, never silently.
  // An empty value still means "the remembered id" here: when the catalog is
  // already loaded at mount, the restore above has not reached `value` yet.
  useEffect(() => {
    if (!options?.length) return;
    const current = value || readRememberedModel() || "";
    if (current && options.some((option) => option.id === current)) {
      if (current !== value) change.current(current);
      return;
    }
    const next = defaultInterviewModel(options, null);
    if (current && next !== current) setNotice({ previous: current, next });
    if (next) change.current(next);
  }, [options, value]);

  const filtered = useMemo(
    () => (options ?? []).filter((option) => matches(option, query)),
    [options, query],
  );
  const recommended = filtered
    .filter((option) => option.recommended)
    .sort((left, right) => (left.rank ?? 99) - (right.rank ?? 99));
  // "All models" lists every other eligible model, grouped visually by the
  // vendor prefix of its id (the id stays visible on each option).
  const others = filtered
    .filter((option) => !option.recommended)
    .sort(
      (left, right) =>
        (left.id.split("/")[0] ?? "").localeCompare(
          right.id.split("/")[0] ?? "",
        ) || left.label.localeCompare(right.label),
    );
  const ordered = [...recommended, ...others];
  const activeId =
    open && active >= 0 && ordered[active]
      ? `${base}-option-${active}`
      : undefined;

  const show = () => {
    onRequestOptions();
    if (!open) {
      setOpen(true);
      const index = ordered.findIndex((option) => option.id === value);
      setActive(index);
    }
  };
  const close = () => {
    setOpen(false);
    setQuery("");
    setTyped(false);
    setActive(-1);
  };
  const choose = (option: InterviewModelOption) => {
    onChange(option.id);
    rememberModel(option.id);
    setNotice(null);
    close();
    input.current?.focus();
  };
  const move = (index: number) => {
    if (!ordered.length) return;
    const next = Math.max(0, Math.min(ordered.length - 1, index));
    setActive(next);
    document
      .getElementById(`${base}-option-${next}`)
      ?.scrollIntoView?.({ block: "nearest" });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        if (!open) {
          show();
          if (!ordered.some((option) => option.id === value)) move(0);
        } else move(active + 1);
        return;
      case "ArrowUp":
        event.preventDefault();
        if (!open) show();
        move(active < 0 ? ordered.length - 1 : active - 1);
        return;
      case "Home":
        if (!open) return;
        event.preventDefault();
        move(0);
        return;
      case "End":
        if (!open) return;
        event.preventDefault();
        move(ordered.length - 1);
        return;
      case "Enter":
        if (!open) return;
        event.preventDefault();
        if (ordered[active]) choose(ordered[active]);
        return;
      case "Escape":
        if (open || query) {
          event.preventDefault();
          close();
        }
        return;
      case "Tab":
        if (open) close();
        return;
    }
  };

  const price = (amount: string | null) =>
    amount === null ? t("priceUnknown") : formatUsdPerMillion(amount, locale);
  // Options are reached through aria-activedescendant from the input, which
  // handles every key; a pointer can also pick one.
  const renderOption = (option: InterviewModelOption, index: number) => (
    // biome-ignore lint/a11y/useKeyWithClickEvents: keys handled by the combobox input
    <div
      key={option.id}
      id={`${base}-option-${index}`}
      role="option"
      tabIndex={-1}
      aria-selected={option.id === value}
      data-active={index === active || undefined}
      className="cursor-pointer rounded-pk px-3 py-2 data-[active]:bg-pk-accent-soft aria-selected:font-semibold"
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => choose(option)}
      onMouseMove={() => setActive(index)}
    >
      <span className="block">
        <bdi>{option.label}</bdi>
        {option.inputPricePer1k !== null &&
        option.outputPricePer1k !== null &&
        /^0(?:\.0+)?$/.test(option.inputPricePer1k) &&
        /^0(?:\.0+)?$/.test(option.outputPricePer1k) ? (
          <span className="ms-2 rounded bg-pk-success-soft px-1.5 py-0.5 text-xs font-medium text-pk-success">
            {t("free")}
          </span>
        ) : null}
      </span>
      <span className="block text-sm text-pk-ink-muted">
        <bdi dir="ltr">{option.id}</bdi>
        {" · "}
        {t("optionPrices", {
          input: price(option.inputPricePer1k),
          output: price(option.outputPricePer1k),
        })}
      </span>
    </div>
  );

  const count = options ? filtered.length : null;
  return (
    <div className="relative min-w-0" data-practice-model-combobox>
      <label htmlFor={inputId} className="block">
        {practice("model")}
      </label>
      <div className="relative">
        <div className="flex min-w-0 gap-2">
          <input
            id={inputId}
            ref={input}
            role="combobox"
            type="text"
            dir="ltr"
            autoComplete="off"
            spellCheck={false}
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={listId}
            aria-activedescendant={activeId}
            aria-describedby={`${base}-help`}
            disabled={disabled}
            placeholder={t("placeholder")}
            className={pkControlClass}
            value={open && typed ? query : selectedLabel}
            onFocus={(event) => {
              // Select the shown model so typing starts a new search.
              event.currentTarget.select();
              onRequestOptions();
            }}
            onClick={show}
            onChange={(event) => {
              const value = event.target.value;
              // The first keystroke replaces the selected (highlighted)
              // name; one typed after it searches only for the new text.
              setQuery(
                !typed && selectedLabel && value.startsWith(selectedLabel)
                  ? value.slice(selectedLabel.length)
                  : value,
              );
              setTyped(true);
              setOpen(true);
              setActive(0);
              onRequestOptions();
            }}
            onKeyDown={onKeyDown}
            onBlur={close}
          />
          <button
            type="button"
            tabIndex={-1}
            aria-label={t("toggle")}
            aria-controls={listId}
            aria-expanded={open}
            disabled={disabled}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-pk border border-pk-line-strong bg-pk-surface text-pk-ink-muted hover:border-pk-ink-muted hover:text-pk-ink disabled:cursor-not-allowed disabled:bg-pk-sunken"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              input.current?.focus();
              if (open) close();
              else show();
            }}
            data-practice-model-toggle
          >
            <ChevronDown
              aria-hidden
              className={`size-4 motion-safe:transition-transform ${open ? "rotate-180" : ""}`}
            />
          </button>
        </div>
        <div
          id={listId}
          role="listbox"
          tabIndex={-1}
          aria-label={t("listLabel")}
          hidden={!open || !ordered.length}
          className="absolute inset-x-0 z-20 mt-1 max-h-80 overflow-y-auto rounded-pk border border-pk-line bg-pk-surface p-1 shadow-pk-md"
        >
          {recommended.length ? (
            <div role="presentation">
              <p
                id={`${base}-recommended`}
                role="presentation"
                className="px-3 pt-2 text-xs font-semibold uppercase text-pk-ink-muted"
              >
                {t("recommended")}
              </p>
              <div role="group" aria-labelledby={`${base}-recommended`}>
                {recommended.map((option, index) =>
                  renderOption(option, index),
                )}
              </div>
            </div>
          ) : null}
          {others.length ? (
            <div role="presentation">
              <p
                id={`${base}-all`}
                role="presentation"
                className="px-3 pt-2 text-xs font-semibold uppercase text-pk-ink-muted"
              >
                {t("all")}
              </p>
              <div role="group" aria-labelledby={`${base}-all`}>
                {others.map((option, index) =>
                  renderOption(option, recommended.length + index),
                )}
              </div>
            </div>
          ) : null}
        </div>
      </div>
      {/* P1-14: the selected name is in the field; the old "Selected
          model" line repeated it. */}
      <p id={`${base}-help`} className="mt-1 text-sm text-pk-ink-muted">
        {t("help")}
      </p>
      <PkDisclosure
        summary={t("recommendationDetails")}
        className="mt-2 border-0"
        summaryClassName="px-0 font-normal text-pk-ink-muted"
      >
        <p>
          {t("recommendedNote", {
            date: new Intl.DateTimeFormat(locale, {
              dateStyle: "long",
              timeZone: "UTC",
            }).format(new Date(`${RECOMMENDATIONS_VERIFIED_ON}T00:00:00Z`)),
          })}
        </p>
      </PkDisclosure>
      <p className="sr-only" aria-live="polite" data-practice-model-count>
        {open && count !== null ? t("count", { count }) : ""}
      </p>
      <div
        className="min-h-6 text-sm"
        role="status"
        data-practice-model-state={status}
      >
        {status === "loading" && open ? t("loading") : null}
        {status === "ready" && open && query && !filtered.length
          ? t("noResults")
          : null}
        {status === "ready" && stale ? t("stale") : null}
        {notice ? (
          <span data-practice-model-notice>
            {t("retired", {
              previous: isolate(notice.previous),
              next: isolate(notice.next),
            })}
          </span>
        ) : null}
      </div>
      {status === "error" ? (
        <div className="space-y-2" data-practice-model-error>
          <p>{t("error")}</p>
          <button
            type="button"
            className="min-h-11 rounded-pk border border-pk-line-strong px-4"
            onClick={onRetry}
          >
            {t("retry")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
