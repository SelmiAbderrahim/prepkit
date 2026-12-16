"use client";

import { ChevronDown, X } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";

import { cn } from "@/lib/utils";

import { PkCallout, type PkCalloutTone } from "./callout";

export type PkNotice = {
  /** Stable id; dismissal is remembered under it. Never put data in it. */
  id: string;
  tone?: PkCalloutTone;
  title: string;
  body?: React.ReactNode;
  actions?: React.ReactNode;
  /** Defaults to true. Required notices (licences, policy) pass false. */
  dismissible?: boolean;
  /** `data-*` hooks for the notice's list item. Never put user data here. */
  attributes?: Record<`data-${string}`, string | boolean>;
};

export type PkNoticeStorage = "local" | "session" | "none";

const KEY_PREFIX = "prepkit.notice.dismissed.";

function store(kind: PkNoticeStorage): Storage | null {
  if (kind === "none") return null;
  try {
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

/** Ids this browser dismissed earlier; empty when storage is unavailable. */
export function readDismissedNotices(
  ids: readonly string[],
  kind: PkNoticeStorage,
): Set<string> {
  const storage = store(kind);
  const found = new Set<string>();
  if (!storage) return found;
  for (const id of ids) {
    try {
      if (storage.getItem(KEY_PREFIX + id) === "1") found.add(id);
    } catch {
      return found;
    }
  }
  return found;
}

function rememberDismissal(id: string, kind: PkNoticeStorage) {
  try {
    store(kind)?.setItem(KEY_PREFIX + id, "1");
  } catch {
    // Private mode or full storage: the notice stays hidden for this view.
  }
}

/**
 * Prompt 62 SF.12: one region for page notices. Several notices merge into
 * a single labelled region: the first `visibleCount` show, the rest sit in
 * a collapsed list behind one toggle. Each dismissible notice has a close
 * button; the choice is remembered per notice id (only the id and "1" are
 * stored, in try/catch). The server renders every notice visible, and a
 * remembered dismissal hides it after hydration, so nothing starts hidden
 * and pops in later.
 */
export function PkNoticeArea({
  notices,
  storage = "local",
  visibleCount = 1,
  clientOnly = false,
  className,
}: {
  notices: readonly PkNotice[];
  storage?: PkNoticeStorage;
  visibleCount?: number;
  /**
   * The area is only ever rendered in the browser (inside a `ssr: false`
   * leaf), so remembered dismissals are read on the first render and a
   * dismissed notice never flashes in and out. Leave false for anything
   * the server renders: it would not match the HTML.
   */
  clientOnly?: boolean;
  className?: string;
}) {
  const t = useTranslations("prepkit.ui.notices");
  const listId = React.useId();
  const region = React.useRef<HTMLElement>(null);
  const [dismissed, setDismissed] = React.useState<ReadonlySet<string>>(() =>
    clientOnly && typeof window !== "undefined"
      ? readDismissedNotices(
          notices.map((notice) => notice.id),
          storage,
        )
      : new Set(),
  );
  const [expanded, setExpanded] = React.useState(false);
  const ids = notices.map((notice) => notice.id).join("\n");

  React.useEffect(() => {
    const remembered = readDismissedNotices(ids.split("\n"), storage);
    if (remembered.size) setDismissed(remembered);
  }, [ids, storage]);

  const shown = notices.filter((notice) => !dismissed.has(notice.id));
  if (shown.length === 0) return null;
  const head = shown.slice(0, Math.max(1, visibleCount));
  const rest = shown.slice(head.length);

  const dismiss = (id: string) => {
    rememberDismissal(id, storage);
    setDismissed((previous) => new Set(previous).add(id));
    // The focused button is about to go; keep focus in the region.
    region.current?.focus();
  };

  const renderNotice = (notice: PkNotice) => (
    <li key={notice.id} {...notice.attributes} data-notice-id={notice.id}>
      <PkCallout
        tone={notice.tone}
        title={notice.title}
        actions={notice.actions}
        dismiss={
          notice.dismissible === false ? undefined : (
            <button
              type="button"
              aria-label={t("dismiss", { title: notice.title })}
              onClick={() => dismiss(notice.id)}
              className="inline-flex size-11 items-center justify-center rounded-pk text-pk-ink-muted hover:bg-pk-surface hover:text-pk-ink"
            >
              <X aria-hidden className="size-4" />
            </button>
          )
        }
      >
        {notice.body}
      </PkCallout>
    </li>
  );

  return (
    <section
      ref={region}
      tabIndex={-1}
      aria-label={t("label")}
      data-pk-notice-area
      className={cn("flex flex-col gap-2 text-start", className)}
    >
      <ul className="flex flex-col gap-2">{head.map(renderNotice)}</ul>
      {rest.length > 0 ? (
        <>
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={listId}
            onClick={() => setExpanded((value) => !value)}
            className="inline-flex min-h-11 items-center gap-1.5 self-start rounded-pk px-2 text-sm font-medium text-pk-accent-text hover:bg-pk-sunken"
          >
            <ChevronDown
              aria-hidden
              className={cn(
                "size-4 transition-transform duration-150 motion-reduce:transition-none",
                expanded && "rotate-180",
              )}
            />
            {expanded ? t("showFewer") : t("showMore", { count: rest.length })}
          </button>
          <ul
            id={listId}
            hidden={!expanded}
            // `hidden` alone loses to a display utility; switch the class too.
            className={cn("flex-col gap-2", expanded ? "flex" : "hidden")}
          >
            {rest.map(renderNotice)}
          </ul>
        </>
      ) : null}
    </section>
  );
}
