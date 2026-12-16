"use client";

// Prompt 71 P7.2: the list of guides (ported from Pulsy `components/guide/guide-picker.tsx`): "What do you want to
// do?", a search over titles and keywords, "Suggested here", then every guide by group. A Radix dialog (focus trap,
// Escape, scrim): a panel above the launcher from `md`, a bottom sheet below, each of a fixed height so the search
// field never moves while the list changes. It draws the rows it is given.
import * as Dialog from "@radix-ui/react-dialog";
import { Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  type KeyboardEvent,
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { pkControlClass } from "@/components/prepkit/field";
import {
  stopGuideTypeAhead,
  takeGuideTypedKeys,
} from "@/lib/prepkit/guide/bridge";
import type { LiveGuideId } from "@/lib/prepkit/guide/ids";
import {
  GUIDE_UNSUPPORTED,
  type GuideSearchOptions,
  type GuideUnsupportedId,
  closestGuides,
  guideSearchWords,
  guideUnsupportedIn,
  searchGuides,
} from "@/lib/prepkit/guide/search";
import { cn } from "@/lib/utils";

export interface GuidePickerRow {
  id: LiveGuideId;
  title: string;
  keywords: readonly string[];
  group: string;
  groupName: string;
  steps: number;
  /** A stopped guide's place, from 0: "In progress · Continue from step N". */
  resumeAt?: number | null;
  /** Whether step `resumeAt` can be opened on its own page; else the row offers "Start again". */
  resumable?: boolean;
  /** Done: from the member's saved `guidesCompleted` only. */
  done?: boolean;
}

type StartSource = "picker" | "suggestion" | "resume";

export interface GuidePickerProps {
  rows: readonly GuidePickerRow[];
  suggested: readonly LiveGuideId[];
  onStart: (
    guide: LiveGuideId,
    options: { source: StartSource; fromStep?: number },
  ) => void;
  onClose: () => void;
  /** The public help index in the interface language: offered when nothing matches. */
  readAllHref: string;
  search?: GuideSearchOptions & {
    unsupportedTerms?: (id: GuideUnsupportedId) => readonly string[];
  };
}

const ROW =
  "flex min-h-11 w-full items-center justify-between gap-3 rounded-pk px-2 py-2 text-start text-sm transition-colors duration-150 hover:bg-pk-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pk-focus motion-reduce:transition-none";
const LINK =
  "inline-flex min-h-11 items-center text-xs text-pk-accent-text underline underline-offset-4";

/** A press on the scrim closes the picker and nothing else: the click that follows never reaches the page under it. */
function swallowNextClick(): void {
  const stop = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
    done();
  };
  const done = () => {
    window.clearTimeout(timer);
    document.removeEventListener("click", stop, true);
  };
  document.addEventListener("click", stop, true);
  const timer = window.setTimeout(done, 1000);
}

export function GuidePicker({
  rows,
  suggested,
  onStart,
  onClose,
  readAllHref,
  search = {},
}: GuidePickerProps) {
  const t = useTranslations("prepkit.guide");
  const input = useRef<HTMLInputElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  // Closed to start a guide: the guide's card takes the focus, so the picker returns it nowhere.
  const starting = useRef(false);
  const start: GuidePickerProps["onStart"] = (guide, options) => {
    starting.current = true;
    onStart(guide, options);
  };
  const [q, setQ] = useState("");
  const options = useMemo<GuideSearchOptions>(
    () => ({ ignore: search.ignore }),
    [search.ignore],
  );
  const words = useMemo(() => guideSearchWords(q, options), [q, options]);
  const found = useMemo(
    () => searchGuides(rows, q, options),
    [rows, q, options],
  );
  const closest = useMemo(
    () => (found.length === 0 ? closestGuides(rows, q, options) : []),
    [found.length, rows, q, options],
  );
  const unsupported = useMemo(
    () =>
      search.unsupportedTerms
        ? guideUnsupportedIn(q, search.unsupportedTerms)
        : [],
    [q, search.unsupportedTerms],
  );
  const byId = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows]);
  const suggestions = useMemo(
    () =>
      q.trim().length === 0
        ? suggested
            .map((id) => byId.get(id))
            .filter((row): row is GuidePickerRow => Boolean(row))
            .slice(0, 3)
        : [],
    [q, suggested, byId],
  );
  // Every guide is listed in its own group; the ones the member finished go last in it.
  const groups = useMemo(() => {
    const out: { key: string; name: string; rows: GuidePickerRow[] }[] = [];
    for (const row of found) {
      const group = out.find((item) => item.key === row.group);
      if (group) group.rows.push(row);
      else out.push({ key: row.group, name: row.groupName, rows: [row] });
    }
    if (words.length === 0)
      for (const group of out)
        group.rows.sort((a, b) => Number(a.done) - Number(b.done));
    return out;
  }, [found, words.length]);

  // The keys typed between the press on "Guide me" and this first drawing (the chunk may have been loading).
  useLayoutEffect(() => {
    const typed = takeGuideTypedKeys();
    if (typed) setQ(typed);
    return () => stopGuideTypeAhead();
  }, []);

  const rowButtons = () =>
    Array.from(
      list.current?.querySelectorAll<HTMLButtonElement>(
        "button[data-guide-start]:not(:disabled)",
      ) ?? [],
    );
  const onFieldKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "ArrowDown") return;
    const first = rowButtons()[0];
    if (!first) return;
    event.preventDefault();
    first.focus();
  };
  const onListKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = rowButtons();
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const move = (to: number) => {
      event.preventDefault();
      buttons[to]?.focus();
    };
    if (event.key === "ArrowDown")
      return move(Math.min(at + 1, buttons.length - 1));
    if (event.key === "ArrowUp") {
      if (at === 0) {
        event.preventDefault();
        input.current?.focus();
        return;
      }
      return move(at - 1);
    }
    if (event.key === "Home") return move(0);
    if (event.key === "End") return move(buttons.length - 1);
    if (
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      event.preventDefault();
      setQ((previous) => previous + event.key);
      input.current?.focus();
    }
  };

  const row = (
    item: GuidePickerRow,
    source: "picker" | "suggestion",
  ): ReactNode => {
    const resumeAt = item.resumeAt;
    const stoppedAt =
      !item.done &&
      resumeAt !== null &&
      resumeAt !== undefined &&
      resumeAt >= 0 &&
      resumeAt < item.steps
        ? resumeAt
        : null;
    // One state per guide: Done wins over a stored place; a place it cannot reopen says "Start again".
    const inProgress = stoppedAt !== null && item.resumable !== false;
    const startAgain = stoppedAt !== null && item.resumable === false;
    const state = item.done
      ? t("picker.doneSteps", { count: item.steps })
      : t("picker.steps", { count: item.steps });
    return (
      <li
        key={`${source}-${item.id}`}
        className="grid"
        data-guide-row={item.id}
        data-source={source}
        data-done={item.done || undefined}
      >
        <button
          type="button"
          className={ROW}
          onClick={() =>
            start(
              item.id,
              inProgress && stoppedAt !== null
                ? { source: "resume", fromStep: stoppedAt }
                : { source },
            )
          }
          data-guide-start
        >
          <span className="font-medium">{item.title}</span>
          <span
            className="shrink-0 text-xs text-pk-ink-muted"
            data-guide-row-state
          >
            {state}
          </span>
        </button>
        {stoppedAt !== null || item.done ? (
          <p className="flex flex-wrap items-center gap-x-3 px-2 text-xs text-pk-ink-muted">
            {inProgress ? (
              <button
                type="button"
                className={LINK}
                onClick={() =>
                  start(item.id, { source: "resume", fromStep: stoppedAt })
                }
                data-guide-resume
              >
                {t("picker.inProgress", { n: stoppedAt + 1 })}
              </button>
            ) : null}
            {startAgain ? (
              <span data-guide-stopped-at>
                {t("picker.stoppedAt", { n: stoppedAt + 1 })}
              </span>
            ) : null}
            <button
              type="button"
              className={LINK}
              onClick={() => start(item.id, { source })}
              data-guide-restart
            >
              {startAgain ? t("picker.startAgain") : t("picker.restart")}
            </button>
          </p>
        ) : null}
      </li>
    );
  };

  const notes = unsupported.map((id) => {
    const entry = GUIDE_UNSUPPORTED.find((item) => item.id === id);
    const nearest = entry ? byId.get(entry.guide) : undefined;
    return (
      <div
        key={id}
        className="grid gap-1 rounded-pk border border-pk-line px-3 py-2"
        data-guide-unsupported={id}
      >
        <p className="text-sm">{t(`search.unsupported.${id}.text`)}</p>
        {nearest ? (
          <button
            type="button"
            className={cn(LINK, "justify-self-start")}
            onClick={() => start(nearest.id, { source: "picker" })}
            data-guide-nearest
          >
            {t("search.nearest", { title: nearest.title })}
          </button>
        ) : null}
      </div>
    );
  });

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          data-pk-portal
          className="fixed inset-0 z-50 bg-pk-overlay/50"
        />
        <Dialog.Content
          data-pk-portal
          data-guide-picker=""
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            input.current?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            if (starting.current) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            event.preventDefault();
            swallowNextClick();
            onClose();
          }}
          className="pk-root fixed inset-x-0 bottom-0 z-50 flex h-[85dvh] w-full flex-col rounded-t-pk-lg border border-pk-line bg-pk-surface text-pk-ink shadow-pk-sm md:inset-x-auto md:end-4 md:bottom-20 md:h-[min(34rem,calc(100dvh-7rem))] md:w-[26rem] md:rounded-pk-lg"
        >
          <div className="grid shrink-0 gap-3 border-b border-pk-line p-4 pe-14">
            <Dialog.Title className="text-base font-semibold">
              {t("picker.title")}
            </Dialog.Title>
            <Dialog.Description className="sr-only">
              {t("picker.description")}
            </Dialog.Description>
            <div className="relative">
              <Search
                aria-hidden
                className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-pk-ink-muted"
              />
              <input
                ref={input}
                type="search"
                value={q}
                onChange={(event) => setQ(event.target.value)}
                onKeyDown={onFieldKey}
                placeholder={t("picker.search")}
                aria-label={t("picker.search")}
                className={cn(pkControlClass, "ps-9")}
                data-guide-search
              />
            </div>
            <Dialog.Close
              className="absolute end-3 top-3 inline-flex size-11 items-center justify-center rounded-pk text-pk-ink-muted hover:bg-pk-sunken"
              aria-label={t("picker.close")}
            >
              <X aria-hidden className="size-5" />
            </Dialog.Close>
          </div>
          <div
            ref={list}
            className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto p-4"
            onKeyDown={onListKey}
            data-guide-list
          >
            {notes}
            {suggestions.length > 0 ? (
              <section aria-labelledby="pk-guide-picker-suggested">
                <h3
                  id="pk-guide-picker-suggested"
                  className="px-2 pb-1 text-xs font-medium text-pk-ink-muted"
                >
                  {t("picker.suggested")}
                </h3>
                <ul className="grid" data-guide-suggested>
                  {suggestions.map((item) => row(item, "suggestion"))}
                </ul>
              </section>
            ) : null}
            {found.length === 0 ? (
              <div className="grid gap-2 px-2" role="status" data-guide-empty>
                <p className="text-sm">
                  {t("picker.empty", { query: q.trim() })}
                </p>
                {unsupported.length === 0 ? (
                  <p className="text-xs text-pk-ink-muted">
                    {t("search.emptyHint")}
                  </p>
                ) : null}
                {closest.length > 0 ? (
                  <section aria-labelledby="pk-guide-picker-closest">
                    <h3
                      id="pk-guide-picker-closest"
                      className="pb-1 text-xs font-medium text-pk-ink-muted"
                    >
                      {t("search.closest")}
                    </h3>
                    <ul className="grid" data-guide-closest>
                      {closest.map((item) => row(item, "picker"))}
                    </ul>
                  </section>
                ) : null}
                <a
                  href={readAllHref}
                  className="inline-flex min-h-11 items-center text-sm text-pk-accent-text underline underline-offset-4"
                  data-guide-read-all
                >
                  {t("picker.readAll")}
                </a>
              </div>
            ) : (
              <section
                aria-label={
                  words.length > 0 ? t("picker.results") : t("picker.all")
                }
              >
                {words.length === 0 ? (
                  <h3 className="px-2 pb-1 text-xs font-medium text-pk-ink-muted">
                    {t("picker.all")}
                  </h3>
                ) : null}
                {groups.map((group) => (
                  <div key={group.key} className="grid gap-1 pt-2">
                    <h4 className="px-2 text-sm font-semibold">{group.name}</h4>
                    <ul className="grid" data-group={group.key}>
                      {group.rows.map((item) => row(item, "picker"))}
                    </ul>
                  </div>
                ))}
              </section>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
