"use client";

import { Check, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { PkButton } from "@/components/prepkit/button";
import {
  useMemberMode,
  useSignInHref,
} from "@/components/prepkit/detail/use-member";
import type { Locale } from "@/lib/i18n/config";
import {
  FLASHCARD_GUEST_EVENT,
  clearFlashcardGuest,
  flashcardMergeRequestId,
  readFlashcardGuest,
  withFlashcardMark,
  writeFlashcardGuest,
} from "@/lib/prepkit/flashcard-guest";
import {
  type FlashcardGuestEntry,
  type FlashcardMark,
  type FlashcardStatus,
  orderDeck,
  sessionSummary,
} from "@/lib/prepkit/flashcards";
import { guideDid, guideTarget } from "@/lib/prepkit/guide/entry";
import {
  classifyActionError,
  isOffline,
  newRequestId,
} from "@/lib/prepkit/member-action-errors";
import { trpc } from "@/lib/trpc/client";

/**
 * Prompt 68: the flashcard deck, the only client leaf of the page. Cards
 * arrive fully server-rendered (the first card's front is in the HTML).
 * Guests keep marks in this browser; members save them with
 * `flashcards.mark`. Signing in is never needed to flip or mark. A mark is
 * the member's own self-assessment. Nothing here sends analytics.
 */
export type DeckCard = {
  slug: string;
  /** Locale-prefixed detail page. */
  href: string;
  title: string;
  prompt: string;
  hints: string[];
  outline: string[];
  pitfalls: string[];
  /** Code shown with the prompt; always LTR and never translated. */
  snippet: { language: string; label: string; code: string } | null;
  /** "PrepKit's estimate: Medium", localized on the server. */
  difficulty: string;
  topic: string;
};

const FIELD =
  "input, textarea, select, [contenteditable=''], [contenteditable='true']";

function inField(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest(FIELD));
}
function onControl(target: EventTarget | null) {
  return (
    target instanceof Element &&
    Boolean(target.closest("button, a, summary, [role='button']"))
  );
}

type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved" }
  | { kind: "failed"; retry: () => void }
  | { kind: "conflict" };

export function FlashcardDeck({
  locale,
  cards,
  label,
  nextHref,
  againHref,
}: {
  locale: Locale;
  cards: DeckCard[];
  /** The server-rendered "PrepKit-written" label shown on every card. */
  label: ReactNode;
  /** The next deck of this filter, if there is one. */
  nextHref: string | null;
  /** This deck again (a full page load re-reads marks). */
  againHref: string;
}) {
  const t = useTranslations("prepkit.flashcards");
  const mode = useMemberMode();
  const signInHref = useSignInHref(locale);
  const slugs = useMemo(() => cards.map((card) => card.slug), [cards]);

  // Guest marks, kept in sync across leaves and tabs.
  const [guest, setGuest] = useState<FlashcardGuestEntry[] | null>(null);
  useEffect(() => {
    const refresh = () => {
      const read = readFlashcardGuest();
      setGuest(read.kind === "ready" ? read.entries : []);
    };
    refresh();
    window.addEventListener(FLASHCARD_GUEST_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(FLASHCARD_GUEST_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  const utils = trpc.useUtils();
  const progress = trpc.flashcards.progress.useQuery(
    { slugs },
    { enabled: mode === "member", retry: false },
  );
  const markMutation = trpc.flashcards.mark.useMutation();

  // Marks made on this page that the account has not confirmed yet.
  const [local, setLocal] = useState<Map<string, FlashcardMark>>(new Map());
  const marks = useMemo(() => {
    const out = new Map<string, FlashcardMark>();
    if (mode === "member")
      for (const row of progress.data ?? [])
        out.set(row.slug, { status: row.status, updatedAt: row.updatedAt });
    else
      for (const entry of guest ?? [])
        out.set(entry.slug, {
          status: entry.status,
          updatedAt: entry.updatedAt,
        });
    for (const [slug, mark] of local) out.set(slug, mark);
    return out;
  }, [mode, progress.data, guest, local]);
  const versions = useMemo(
    () => new Map((progress.data ?? []).map((row) => [row.slug, row.version])),
    [progress.data],
  );

  // Server order first; once stored marks are known, and before the reader
  // has done anything, review cards move to the front.
  const [order, setOrder] = useState<string[]>(slugs);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [session, setSession] = useState<Map<string, FlashcardStatus>>(
    new Map(),
  );
  const [announcement, setAnnouncement] = useState("");
  const [save, setSave] = useState<SaveState>({ kind: "idle" });
  const touched = useRef(false);
  const ready =
    mode === "guest"
      ? guest !== null
      : mode === "member"
        ? !progress.isPending
        : false;
  const ordered = useRef(false);
  useEffect(() => {
    if (!ready || ordered.current || touched.current) return;
    ordered.current = true;
    setOrder(orderDeck(cards, marks).map((card) => card.slug));
  }, [ready, cards, marks]);

  const bySlug = useMemo(
    () => new Map(cards.map((card) => [card.slug, card])),
    [cards],
  );
  const total = order.length;
  const finished = index >= total;
  const card = finished ? null : bySlug.get(order[index] as string);
  const position = t("position", { current: index + 1, total });

  function flip() {
    touched.current = true;
    setRevealed((value) => !value);
  }

  function persist(slug: string, status: FlashcardStatus) {
    const at = new Date();
    setLocal((current) =>
      new Map(current).set(slug, { status, updatedAt: at.toISOString() }),
    );
    if (mode !== "member") {
      // Guests (and a page still checking the session) keep it here.
      const read = readFlashcardGuest();
      if (read.kind === "ready")
        writeFlashcardGuest(withFlashcardMark(read.entries, slug, status, at));
      return;
    }
    const attempt = () => {
      if (isOffline()) {
        setSave({ kind: "failed", retry: attempt });
        return;
      }
      setSave({ kind: "saving" });
      void utils.flashcards.progress.cancel();
      markMutation.mutate(
        {
          slug,
          status,
          expectedVersion: versions.get(slug) ?? 0,
          requestId: newRequestId("flashcard"),
        },
        {
          onSuccess: (row) => {
            utils.flashcards.progress.setData({ slugs }, (rows) => [
              ...(rows ?? []).filter((item) => item.slug !== row.slug),
              row,
            ]);
            setLocal((current) => {
              const next = new Map(current);
              next.delete(slug);
              return next;
            });
            setSave({ kind: "saved" });
            // Prompt 71 P7.3: the server holds the mark.
            guideDid("flashcard-marked");
          },
          onError: (error) => {
            if (classifyActionError(error) === "conflict") {
              void progress.refetch();
              setSave({ kind: "conflict" });
              return;
            }
            // The mark stays on this page; the retry sends it again.
            setSave({ kind: "failed", retry: attempt });
          },
        },
      );
    };
    attempt();
  }

  function markCard(status: FlashcardStatus) {
    if (!card || !revealed) return;
    touched.current = true;
    persist(card.slug, status);
    setSession((current) => new Map(current).set(card.slug, status));
    const next = index + 1;
    setIndex(next);
    setRevealed(false);
    const marked =
      status === "known" ? t("announceKnown") : t("announceReview");
    const following = bySlug.get(order[next] ?? "");
    setAnnouncement(
      following
        ? `${marked} ${t("announceCard", { current: next + 1, total, title: following.title })}`
        : `${marked} ${t("announceFinished")}`,
    );
  }

  // Shortcuts: Space or Enter flips, 1 marks "Got it", 2 "Review again".
  // They never act inside a form field, and Space or Enter on a button or
  // link keeps its own meaning.
  const keys = useRef({ flip, markCard, finished });
  keys.current = { flip, markCard, finished };
  const onKey = useCallback((event: KeyboardEvent) => {
    if (
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.defaultPrevented
    )
      return;
    if (inField(event.target) || keys.current.finished) return;
    if (event.key === " " || event.key === "Enter") {
      if (onControl(event.target)) return;
      event.preventDefault();
      keys.current.flip();
    } else if (event.key === "1") keys.current.markCard("known");
    else if (event.key === "2") keys.current.markCard("review");
  }, []);
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);

  const summary = sessionSummary(session);
  const stored = card ? marks.get(card.slug) : undefined;
  return (
    <section
      aria-labelledby="pk-flashcards-deck"
      className="space-y-4"
      data-flashcard-deck
      data-mode={mode}
    >
      <h2 id="pk-flashcards-deck" className="sr-only">
        {t("deckLabel")}
      </h2>
      {mode === "member" ? <FlashcardSyncOffer slugs={slugs} /> : null}
      <p aria-live="polite" className="sr-only" data-flashcard-announcer>
        {announcement}
      </p>
      {card ? (
        <article
          className="space-y-4 rounded-pk-lg border border-pk-line bg-pk-surface p-5 sm:p-6"
          data-flashcard={card.slug}
          data-revealed={revealed ? "" : undefined}
          {...guideTarget("flashcards.card")}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-pk-ink-muted">
            <span data-flashcard-position>{position}</span>
            <span className="flex flex-wrap gap-2">
              <span className="inline-flex min-h-7 items-center rounded-full border border-pk-line bg-pk-sunken px-2.5 text-xs font-medium text-pk-ink">
                {card.topic}
              </span>
              <span
                className="inline-flex min-h-7 items-center rounded-full border border-pk-line bg-pk-sunken px-2.5 text-xs font-medium text-pk-ink"
                data-flashcard-difficulty
              >
                {card.difficulty}
              </span>
              {stored ? (
                <span
                  className="inline-flex min-h-7 items-center rounded-full border border-pk-line px-2.5 text-xs font-medium text-pk-ink"
                  data-flashcard-stored={stored.status}
                >
                  {stored.status === "known" ? t("lastKnown") : t("lastReview")}
                </span>
              ) : null}
            </span>
          </div>
          {label}
          <h3 className="text-xl font-semibold tracking-tight text-pk-ink">
            {card.title}
          </h3>
          <p className="leading-relaxed text-pk-ink" data-flashcard-prompt>
            {card.prompt}
          </p>
          {card.snippet ? (
            <figure className="space-y-1">
              <figcaption className="text-xs text-pk-ink-muted">
                {card.snippet.label}
              </figcaption>
              {/* A long line scrolls, so the block takes keyboard focus
                  (axe scrollable-region-focusable). */}
              <pre
                dir="ltr"
                lang="en"
                translate="no"
                // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable code region must take focus.
                tabIndex={0}
                aria-label={card.snippet.label}
                className="overflow-x-auto rounded-pk border border-pk-line bg-pk-sunken p-3 text-start font-mono text-sm leading-relaxed text-pk-ink"
                data-flashcard-snippet
              >
                <code>{card.snippet.code}</code>
              </pre>
            </figure>
          ) : null}
          <div
            // The reveal fades in only without a reduced-motion preference.
            className="space-y-4 border-t border-pk-line pt-4 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-200"
            hidden={!revealed}
            id={`flashcard-back-${card.slug}`}
            data-flashcard-back
          >
            <div className="space-y-2">
              <h4 className="font-semibold text-pk-ink">{t("outline")}</h4>
              <ul className="ms-5 list-disc space-y-1 text-pk-ink">
                {card.outline.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div className="space-y-2">
              <h4 className="font-semibold text-pk-ink">{t("pitfalls")}</h4>
              <ul className="ms-5 list-disc space-y-1 text-pk-ink">
                {card.pitfalls.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <details className="rounded-pk border border-pk-line">
              <summary className="flex min-h-11 cursor-pointer items-center px-3 font-medium text-pk-ink">
                {t("hints")}
              </summary>
              <ol className="ms-8 list-decimal space-y-1 px-3 pb-3 text-pk-ink">
                {card.hints.map((hint) => (
                  <li key={hint}>{hint}</li>
                ))}
              </ol>
            </details>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <PkButton
              type="button"
              variant={revealed ? "secondary" : "primary"}
              aria-expanded={revealed}
              aria-controls={`flashcard-back-${card.slug}`}
              onClick={flip}
              data-flashcard-flip
              {...guideTarget("flashcards.flip")}
            >
              {revealed ? t("hideAnswer") : t("showAnswer")}
            </PkButton>
            {revealed ? (
              <div
                className="flex flex-wrap items-center gap-3"
                {...guideTarget("flashcards.mark")}
              >
                <PkButton
                  type="button"
                  onClick={() => markCard("known")}
                  data-flashcard-mark="known"
                >
                  <Check aria-hidden />
                  {t("gotIt")}
                </PkButton>
                <PkButton
                  type="button"
                  variant="secondary"
                  onClick={() => markCard("review")}
                  data-flashcard-mark="review"
                >
                  <RotateCcw aria-hidden />
                  {t("reviewAgain")}
                </PkButton>
              </div>
            ) : null}
          </div>
          <p className="text-sm text-pk-ink-muted" data-flashcard-note>
            {t("cardNote")}
          </p>
          <p className="text-sm">
            <a
              href={card.href}
              className="inline-flex min-h-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
            >
              {t("openQuestion")}
            </a>
          </p>
        </article>
      ) : (
        <div
          className="space-y-3 rounded-pk-lg border border-pk-line bg-pk-surface p-5 sm:p-6"
          data-flashcard-summary
        >
          <h3 className="text-xl font-semibold tracking-tight text-pk-ink">
            {t("summaryHeading")}
          </h3>
          <p className="text-pk-ink" data-flashcard-summary-counts>
            {t("summaryBody", {
              known: summary.known,
              review: summary.review,
            })}
          </p>
          <div className="flex flex-wrap gap-3">
            <a
              href={againHref}
              className="inline-flex min-h-11 items-center rounded-pk bg-pk-accent px-4 text-sm font-medium text-pk-accent-ink hover:bg-pk-accent-hover"
            >
              {t("again")}
            </a>
            {nextHref ? (
              <a
                href={nextHref}
                className="inline-flex min-h-11 items-center rounded-pk border border-pk-line px-4 text-sm font-medium text-pk-ink hover:bg-pk-sunken"
              >
                {t("next")}
              </a>
            ) : null}
          </div>
        </div>
      )}
      <div className="min-h-6 text-sm" data-flashcard-save={save.kind}>
        {save.kind === "saving" ? (
          <span className="text-pk-ink-muted">{t("saving")}</span>
        ) : save.kind === "saved" ? (
          <span className="text-pk-ink-muted">{t("saved")}</span>
        ) : save.kind === "conflict" ? (
          <span role="alert" className="text-pk-danger">
            {t("conflict")}
          </span>
        ) : save.kind === "failed" ? (
          <span
            role="alert"
            className="flex flex-wrap items-center gap-2 text-pk-danger"
          >
            {t("saveFailed")}
            <PkButton
              type="button"
              variant="ghost"
              onClick={save.retry}
              data-flashcard-retry
            >
              {t("retry")}
            </PkButton>
          </span>
        ) : null}
      </div>
      <p className="text-sm text-pk-ink-muted" data-flashcard-shortcuts>
        {t("shortcuts")}
      </p>
      {mode === "guest" ? (
        <p className="text-sm text-pk-ink-muted" data-flashcard-storage="guest">
          {t("storageGuest")}{" "}
          <a
            href={signInHref}
            className="inline-flex min-h-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
          >
            {t("signIn")}
          </a>
        </p>
      ) : mode === "member" ? (
        <p
          className="text-sm text-pk-ink-muted"
          data-flashcard-storage="member"
        >
          {t("storageMember")}
        </p>
      ) : null}
    </section>
  );
}

/**
 * After sign-in, offers once to add the marks this browser kept to the
 * account. The payload hash is the request id, so a double click or a
 * second tab replays instead of writing twice; local marks are cleared only
 * after the server accepted them.
 */
export function FlashcardSyncOffer({ slugs }: { slugs: string[] }) {
  const t = useTranslations("prepkit.flashcards.sync");
  const [entries, setEntries] = useState<FlashcardGuestEntry[]>([]);
  const [dismissed, setDismissed] = useState(false);
  const [notice, setNotice] = useState<
    { tone: "ok"; text: string } | { tone: "error"; text: string } | null
  >(null);
  const utils = trpc.useUtils();
  const merge = trpc.flashcards.mergeGuest.useMutation();
  useEffect(() => {
    const refresh = () => {
      const read = readFlashcardGuest();
      setEntries(read.kind === "ready" ? read.entries : []);
    };
    refresh();
    window.addEventListener(FLASHCARD_GUEST_EVENT, refresh);
    return () => window.removeEventListener(FLASHCARD_GUEST_EVENT, refresh);
  }, []);
  if (notice?.tone === "ok")
    return (
      <p
        role="status"
        className="text-sm text-pk-ink"
        data-flashcard-sync="done"
      >
        {notice.text}
      </p>
    );
  if (!entries.length || dismissed) return null;
  function send() {
    setNotice(null);
    merge.mutate(
      { requestId: flashcardMergeRequestId(entries), entries },
      {
        onSuccess: (result) => {
          clearFlashcardGuest();
          void utils.flashcards.progress
            .cancel()
            .then(() => utils.flashcards.progress.invalidate({ slugs }));
          setNotice({
            tone: "ok",
            text: t("done", { count: result.merged + result.kept }),
          });
        },
        onError: () => setNotice({ tone: "error", text: t("failed") }),
      },
    );
  }
  return (
    <section
      aria-label={t("title")}
      className="flex flex-col gap-2 rounded-pk-lg border border-pk-info/30 bg-pk-info-soft p-4 text-sm text-pk-ink"
      data-flashcard-sync="offer"
    >
      <p className="font-semibold">{t("title")}</p>
      <p>{t("body", { count: entries.length })}</p>
      <div className="flex flex-wrap items-center gap-3">
        <PkButton
          type="button"
          onClick={send}
          aria-busy={merge.isPending}
          disabled={merge.isPending}
          data-flashcard-sync-action
        >
          {merge.isPending ? t("pending") : t("action")}
        </PkButton>
        <PkButton
          type="button"
          variant="ghost"
          onClick={() => setDismissed(true)}
        >
          {t("dismiss")}
        </PkButton>
      </div>
      {notice?.tone === "error" ? (
        <p role="alert" className="text-pk-danger">
          {notice.text}
        </p>
      ) : null}
    </section>
  );
}
