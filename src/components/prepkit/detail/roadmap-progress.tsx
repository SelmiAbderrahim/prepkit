"use client";

import {
  Check,
  ChevronDown,
  Circle,
  CircleDot,
  Clock,
  ListChecks,
  ListOrdered,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { PkButton } from "@/components/prepkit/button";
import {
  type PkSaveState,
  PkStatusSlot,
} from "@/components/prepkit/status-slot";
import type { Locale } from "@/lib/i18n/config";
import { withLatinDigits } from "@/lib/i18n/numbering";
import { guestCompletedNodes, withGuestNode } from "@/lib/prepkit/guest-state";
import { guideDid, guideTarget } from "@/lib/prepkit/guide/entry";
import {
  classifyActionError,
  isOffline,
  newRequestId,
} from "@/lib/prepkit/member-action-errors";
import { nodeInputId } from "@/lib/prepkit/roadmap-steps";
import {
  type OpenState,
  type StepStatus,
  type TimelineGroup,
  type TimelineStep as TimelineStepData,
  afterMarkedDone,
  collapseAll,
  currentStepId,
  expandAll,
  heroAction,
  openOnly,
  pickActiveStep,
  resolveStepHash,
  revealStep,
  stepStatus,
  toggleOpen,
  visibleStepIds,
} from "@/lib/prepkit/roadmap-timeline";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import {
  ActionMessage,
  type ActionNotice,
  useStateText,
} from "./action-message";
import { GuestSyncOffer } from "./guest-sync-offer";
import {
  type MemberMode,
  useGuestState,
  useMemberMode,
  useSignInHref,
} from "./use-member";

/** Steps as the client needs them: id, source-language title, anchor. */
export type ProgressStep = Pick<
  TimelineStepData,
  "id" | "title" | "number" | "anchor" | "sectionId"
>;

type ProgressContext = {
  mode: MemberMode;
  completed: ReadonlySet<string>;
  busy: boolean;
  loading: boolean;
  /** Saves a step; `onSaved` runs only once the change is kept. */
  toggle: (nodeId: string, completed: boolean, onSaved?: () => void) => void;
  steps: readonly ProgressStep[];
  groups: readonly TimelineGroup[];
  current: string | null;
  open: OpenState;
  /** A reader opening or closing one card; content above never moves. */
  toggleCard: (nodeId: string) => void;
  setAll: (expanded: boolean) => void;
  /** Opens a step, scrolls its header into view and focuses it. */
  goToStep: (nodeId: string, options?: { focus?: boolean }) => void;
  /** Mark done / not done with the timeline's follow-up moves. */
  markStep: (nodeId: string, done: boolean) => void;
  /** The step in view (scroll-spy), for the step lists. */
  active: string | null;
  /** Kept for prompt 64 callers: same as `goToStep`. */
  focusNode: (nodeId: string) => void;
  /** Prompt 68: the active path; "starter" only when the roadmap has one. */
  path: RoadmapPath;
  setPath: (path: RoadmapPath) => void;
  /** Starter step ids (empty without a starter track). */
  starter: ReadonlySet<string>;
  /** Steps shown for the active path (completed steps always stay). */
  visible: ReadonlySet<string>;
};

export type RoadmapPath = "full" | "starter";

/** A top-level roadmap section and every step id in its subtree. */
export type RoadmapSection = { id: string; nodeIds: string[] };

export { nodeInputId };

const SAVED_FLASH_MS = 2500;

/**
 * Prompt 62 P1-30: whole-number progress for display. Any finished step
 * shows at least "<1%" (never "0%"), and an unfinished roadmap never
 * rounds up to 100%. `ratio` (0 to 1) drives the visual bar.
 */
export function progressPercent(done: number, total: number) {
  const ratio = total > 0 ? Math.min(Math.max(done / total, 0), 1) : 0;
  let whole = Math.round(ratio * 100);
  if (done < total && whole === 100) whole = 99;
  return { ratio, whole, belowOne: done > 0 && whole === 0 };
}

/** The localized percentage text, e.g. "3%", "3 %", "<1%" or "1%未満". */
export function usePercentLabel() {
  const locale = useLocale();
  const t = useTranslations("prepkit.detail.progress");
  return (done: number, total: number) => {
    const { whole, belowOne } = progressPercent(done, total);
    // Latin digits in every engine, or WebKit re-renders the server's
    // "10%" as "١٠٪" on /ar and React reports hydration error #418.
    const format = new Intl.NumberFormat(withLatinDigits(locale), {
      style: "percent",
    });
    return belowOne
      ? t("percentBelowOne", { percent: format.format(0.01) })
      : format.format(whole / 100);
  };
}

const Context = createContext<ProgressContext | null>(null);

type ProgressState = {
  /** P1-30: the inline step-save status (PkStatusSlot). */
  saveState: PkSaveState;
  notice: ActionNotice | null;
  setNotice: (notice: ActionNotice | null) => void;
  retry: (() => void) | null;
};
const StateContext = createContext<ProgressState | null>(null);

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

function stepHeader(nodeId: string) {
  return document.getElementById(nodeInputId(nodeId));
}

/** True when any part of the element is inside the viewport. */
function inViewport(element: Element | null) {
  if (!element) return false;
  const rect = element.getBoundingClientRect();
  return rect.bottom > 0 && rect.top < window.innerHeight;
}

/**
 * Roadmap progress and the guided timeline for one roadmap. Guests keep
 * completed steps on this device. Members write through
 * `roadmaps.setNodeComplete` with the stored version; one write runs at a
 * time so versions never race.
 *
 * Prompt 66: it also owns which step cards are open (one at a time unless
 * "Expand all"), the step in view for the step lists, deep links
 * (`#step-3-…` and the legacy `#roadmap-node-<id>`) and the single polite
 * announcement of a progress change.
 */
export function RoadmapProgressProvider({
  roadmapId,
  nodeIds,
  steps: stepList,
  groups = [],
  starterIds,
  children,
}: {
  roadmapId: string;
  nodeIds: string[];
  /** Step titles and anchors; defaults to bare ids (older callers). */
  steps?: ProgressStep[];
  groups?: TimelineGroup[];
  /**
   * Prompt 68: the roadmap's starter steps (PrepKit-written roadmaps only).
   * Without any, no path toggle renders and the full path is the only one.
   */
  starterIds?: string[];
  children: ReactNode;
}) {
  const t = useTranslations("prepkit.detail.progress");
  const tl = useTranslations("prepkit.detail.timeline");
  const stateText = useStateText();
  const mode = useMemberMode();
  const [guest, writeGuest] = useGuestState();
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [pending, setPending] = useState<{
    nodeId: string;
    completed: boolean;
  } | null>(null);
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const utils = trpc.useUtils();
  const progress = trpc.roadmaps.progress.useQuery(
    { roadmapId },
    { enabled: mode === "member", retry: false },
  );
  const mutation = trpc.roadmaps.setNodeComplete.useMutation();
  const steps = useMemo<ProgressStep[]>(
    () =>
      stepList ??
      nodeIds.map((id, index) => ({
        id,
        title: "",
        number: index + 1,
        anchor: nodeInputId(id),
        sectionId: null,
      })),
    [stepList, nodeIds],
  );
  const known = useMemo(() => new Set(nodeIds), [nodeIds]);
  // Server render: no progress is known, so step 1 is open (prompt 66 1.6).
  const [open, setOpen] = useState<OpenState>(() =>
    openOnly(nodeIds[0] ?? null),
  );
  const touched = useRef(false);
  const flash = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (flash.current) clearTimeout(flash.current);
    },
    [],
  );

  const row = progress.data?.[0];
  const completed = useMemo(() => {
    const base =
      mode === "member"
        ? (row?.completedNodeIds ?? [])
        : guest.kind === "ready"
          ? guestCompletedNodes(guest.state, roadmapId)
          : [];
    const values = new Set(base.filter((id) => known.has(id)));
    if (pending) {
      if (pending.completed) values.add(pending.nodeId);
      else values.delete(pending.nodeId);
    }
    return values;
  }, [mode, row, guest, roadmapId, known, pending]);
  // Prompt 68: the starter path is a view of the same steps. Its choice
  // lives in component state only (no query parameter, no new URL).
  const starter = useMemo(
    () => new Set((starterIds ?? []).filter((id) => known.has(id))),
    [starterIds, known],
  );
  const [path, setPathState] = useState<RoadmapPath>("full");
  const activePath: RoadmapPath = starter.size ? path : "full";
  const visibleIds = useMemo(
    () => visibleStepIds(nodeIds, activePath, starter, completed),
    [nodeIds, activePath, starter, completed],
  );
  const visible = useMemo(() => new Set(visibleIds), [visibleIds]);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const current = currentStepId(visibleIds, completed);

  function flashSaved() {
    setNotice({ tone: "ok", text: t("saved") });
    if (flash.current) clearTimeout(flash.current);
    flash.current = setTimeout(
      () => setNotice((current) => (current?.tone === "ok" ? null : current)),
      SAVED_FLASH_MS,
    );
  }

  function toggleMember(nodeId: string, next: boolean, onSaved?: () => void) {
    if (isOffline()) {
      setNotice({
        tone: "error",
        kind: "offline",
        text: stateText("offline", ""),
      });
      return;
    }
    setPending({ nodeId, completed: next });
    setNotice(null);
    setRetry(null);
    // A progress read already in flight carries the version before this
    // write; landing after it, it would make the next write conflict.
    void utils.roadmaps.progress.cancel({ roadmapId });
    const expectedVersion = row?.version ?? 0;
    mutation.mutate(
      {
        roadmapId,
        nodeId,
        completed: next,
        expectedVersion,
        requestId: newRequestId("progress"),
      },
      {
        onSuccess: (saved) => {
          // A no-op (already in that state, e.g. a retried request that had
          // landed) keeps the version.
          if (saved) {
            void utils.roadmaps.progress.cancel({ roadmapId });
            utils.roadmaps.progress.setData({ roadmapId }, [saved]);
          } else void progress.refetch();
          setPending(null);
          flashSaved();
          onSaved?.();
          // Prompt 71 P7.3: the server holds the step as done.
          if (saved && next) guideDid("roadmap-step-tracked");
        },
        onError: (error) => {
          setPending(null);
          const kind = classifyActionError(error);
          if (kind === "conflict") {
            void progress.refetch();
            setNotice({ tone: "error", kind, text: t("conflict") });
            return;
          }
          setNotice({
            tone: "error",
            kind,
            text: stateText(kind, t("failed")),
          });
          if (kind === "retry")
            setRetry(() => () => toggleMember(nodeId, next, onSaved));
        },
      },
    );
  }

  function toggle(nodeId: string, next: boolean, onSaved?: () => void) {
    if (mode === "member") {
      toggleMember(nodeId, next, onSaved);
      return;
    }
    if (guest.kind !== "ready") {
      setNotice({ tone: "error", kind: "retry", text: t("failed") });
      return;
    }
    if (!writeGuest(withGuestNode(guest.state, roadmapId, nodeId, next)))
      setNotice({ tone: "error", kind: "retry", text: t("failed") });
    else {
      flashSaved();
      onSaved?.();
    }
  }

  const loading =
    mode === "loading" || (mode === "member" && progress.isPending);

  // Scroll anchoring: a card a reader opens or closes keeps its header where
  // it was, so closing a card above never moves the one being opened.
  const anchor = useRef<{ id: string; top: number } | null>(null);
  const focusAfter = useRef<string | null>(null);
  const [jump, setJump] = useState<{
    id: string;
    focus: boolean;
    seq: number;
  } | null>(null);

  // Runs after every open-state change: `open` is the trigger; the work
  // reads refs captured just before the change.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above.
  useLayoutEffect(() => {
    const kept = anchor.current;
    anchor.current = null;
    if (kept) {
      const header = stepHeader(kept.id);
      if (header) {
        const delta = header.getBoundingClientRect().top - kept.top;
        if (Math.abs(delta) > 0.5) window.scrollBy(0, delta);
      }
    }
    const target = focusAfter.current;
    focusAfter.current = null;
    if (target) {
      const header = stepHeader(target);
      header?.focus({ preventScroll: true });
      if (header && !inViewport(header))
        header.scrollIntoView({ block: "nearest" });
    }
  }, [open]);

  useEffect(() => {
    if (!jump) return;
    const header = stepHeader(jump.id);
    if (!header) return;
    header.scrollIntoView({
      block: "start",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
    if (jump.focus) header.focus({ preventScroll: true });
  }, [jump]);

  const goToStep = useCallback(
    (nodeId: string, options?: { focus?: boolean }) => {
      touched.current = true;
      // A deep link to a step the starter path hides shows the full path.
      if (!visibleRef.current.has(nodeId)) setPathState("full");
      setOpen((state) => revealStep(state, nodeId));
      setJump((previous) => ({
        id: nodeId,
        focus: options?.focus ?? true,
        seq: (previous?.seq ?? 0) + 1,
      }));
    },
    [],
  );

  const toggleCard = useCallback((nodeId: string) => {
    touched.current = true;
    const header = stepHeader(nodeId);
    if (header)
      anchor.current = { id: nodeId, top: header.getBoundingClientRect().top };
    setOpen((state) => toggleOpen(state, nodeId));
  }, []);

  const setAll = useCallback(
    (expanded: boolean) => {
      touched.current = true;
      setOpen(expanded ? expandAll(visibleIds) : collapseAll());
    },
    [visibleIds],
  );

  function setPath(next: RoadmapPath) {
    if (!starter.size || next === activePath) return;
    setPathState(next);
    const count =
      next === "starter"
        ? visibleStepIds(nodeIds, "starter", starter, completed).length
        : nodeIds.length;
    setAnnouncement(
      next === "starter"
        ? tl("starterAnnounce", { count })
        : tl("fullAnnounce", { count }),
    );
  }

  function markStep(nodeId: string, done: boolean) {
    const title = steps.find((step) => step.id === nodeId)?.title ?? "";
    const count = completed.has(nodeId)
      ? completed.size - (done ? 0 : 1)
      : completed.size + (done ? 1 : 0);
    const after = new Set(completed);
    if (done) after.add(nodeId);
    else after.delete(nodeId);
    toggle(nodeId, done, () => {
      setAnnouncement(
        done
          ? tl("announceDone", { title, done: count, total: nodeIds.length })
          : tl("announceNotDone", {
              title,
              done: count,
              total: nodeIds.length,
            }),
      );
      if (!done) return;
      touched.current = true;
      const next = currentStepId(visibleIds, after);
      const header = stepHeader(nodeId);
      if (header)
        anchor.current = {
          id: nodeId,
          top: header.getBoundingClientRect().top,
        };
      setOpen((state) => {
        const moved = afterMarkedDone(state, next);
        if (moved !== state) focusAfter.current = next ?? nodeId;
        return moved;
      });
    });
  }

  // Once progress is known, the current step opens (prompt 66 4.8). To keep
  // the saved state arriving after hydration from shifting what the reader
  // sees (4.11), the server-opened card stays open while it is on screen.
  useEffect(() => {
    if (loading || touched.current) return;
    touched.current = true;
    const first = nodeIds[0];
    if (!first || current === first) return;
    const firstBody = document.getElementById(`step-body-${first}`);
    const keepFirst = inViewport(firstBody);
    setOpen((state) => {
      const next = new Set(keepFirst ? state.open : []);
      if (current) next.add(current);
      return { open: next, all: false };
    });
  }, [loading, nodeIds, current]);

  // Deep links: `#step-3-…`, the legacy `#roadmap-node-<id>` (practice
  // question pages) and the license texts (`#license-text-*`).
  const stepsRef = useRef(steps);
  stepsRef.current = steps;
  useEffect(() => {
    const openHash = () => {
      const hash = window.location.hash;
      const id = resolveStepHash(hash, stepsRef.current);
      if (id) {
        goToStep(id);
        return;
      }
      const target =
        hash.length > 1
          ? document.getElementById(decodeURIComponent(hash.slice(1)))
          : null;
      if (target instanceof HTMLDetailsElement) target.open = true;
    };
    openHash();
    window.addEventListener("hashchange", openHash);
    return () => window.removeEventListener("hashchange", openHash);
  }, [goToStep]);

  // Scroll-spy: one IntersectionObserver over the step rows, a band below
  // the sticky header; no scroll listener.
  const [active, setActive] = useState<string | null>(nodeIds[0] ?? null);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const rows = nodeIds
      .map((id) => document.querySelector(`[data-timeline-step="${id}"]`))
      .filter((row): row is Element => row !== null);
    if (!rows.length) return;
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.timelineStep;
          if (!id) continue;
          if (entry.isIntersecting) visible.add(id);
          else visible.delete(id);
        }
        setActive((previous) => pickActiveStep(nodeIds, visible, previous));
      },
      { rootMargin: "-140px 0px -50% 0px" },
    );
    for (const row of rows) observer.observe(row);
    return () => observer.disconnect();
  }, [nodeIds]);

  const value: ProgressContext = {
    mode,
    completed,
    busy: mutation.isPending,
    loading,
    toggle,
    steps,
    groups,
    current,
    open,
    toggleCard,
    setAll,
    goToStep,
    markStep,
    active,
    focusNode: goToStep,
    path: activePath,
    setPath,
    starter,
    visible,
  };
  return (
    <Context.Provider value={value}>
      <StateContext.Provider
        value={{
          saveState: pending
            ? "saving"
            : notice?.tone === "ok"
              ? "saved"
              : notice?.tone === "error" || (!notice && progress.isError)
                ? "error"
                : "idle",
          notice:
            notice ??
            (progress.isError
              ? {
                  tone: "error",
                  kind: classifyActionError(progress.error),
                  text: stateText(
                    classifyActionError(progress.error),
                    t("failed"),
                  ),
                }
              : null),
          setNotice,
          retry:
            retry ?? (progress.isError ? () => void progress.refetch() : null),
        }}
      >
        {children}
        {/* Prompt 66 7.5: the one polite region for progress changes. */}
        <p aria-live="polite" className="sr-only" data-progress-announcer>
          {announcement}
        </p>
      </StateContext.Provider>
    </Context.Provider>
  );
}

function useProgress() {
  const value = useContext(Context);
  if (!value) throw new Error("RoadmapProgressProvider is missing");
  return value;
}

const STATUS_ICON = {
  done: Check,
  current: CircleDot,
  todo: Circle,
} as const;

/** The localized word for a step status (literal keys for the i18n audit). */
function useStatusLabel() {
  const t = useTranslations("prepkit.detail.timeline");
  return (status: StepStatus) =>
    status === "done"
      ? t("status.done")
      : status === "current"
        ? t("status.current")
        : t("status.todo");
}

/** Text and shape for a step status; never colour alone (prompt 66 4.3). */
function StatusPill({ status }: { status: StepStatus }) {
  const label = useStatusLabel();
  const Icon = STATUS_ICON[status];
  return (
    <span
      data-step-status={status}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[13px] font-semibold leading-5",
        status === "done" && "bg-pk-accent-soft text-pk-accent-text",
        status === "current" && "bg-pk-accent text-pk-accent-ink",
        status === "todo" && "border border-pk-line-strong text-pk-ink-muted",
      )}
    >
      <Icon aria-hidden className="size-3.5" strokeWidth={2.5} />
      {label(status)}
    </span>
  );
}

/**
 * One numbered step on the path (prompt 66 4.1-4.3): a circle joined to the
 * next step by a connector, and a card whose header is a real disclosure
 * button. The body is server-rendered and stays in the DOM when closed
 * (`hidden="until-found"` after hydration, so find-in-page opens it).
 */
export function TimelineStep({
  nodeId,
  level,
  meta,
  badge,
  children,
}: {
  nodeId: string;
  /** Heading level of the step title (3 at the top, deeper in groups). */
  level: 3 | 4 | 5 | 6;
  /** "about 6 hours · 3 resources", localized on the server. */
  meta?: string;
  /** Prompt 68: the server-rendered "Starter step" badge, if any. */
  badge?: ReactNode;
  children?: ReactNode;
}) {
  const { steps, completed, current, open, toggleCard, goToStep, visible } =
    useProgress();
  const step = steps.find((item) => item.id === nodeId);
  const status = stepStatus(nodeId, completed, current);
  const isOpen = open.open.has(nodeId);
  const bodyId = `step-body-${nodeId}`;
  const body = useRef<HTMLDivElement>(null);
  const Heading = `h${level}` as const;
  // `hidden` from the server becomes `until-found` so find-in-page can open
  // a closed step. The first pass runs in idle time: flipping every closed
  // body inside the hydration task made it a long task (prompt 66 7.10).
  // Later closes flip at once.
  const initialFlip = useRef(true);
  useLayoutEffect(() => {
    const element = body.current;
    const initial = initialFlip.current;
    initialFlip.current = false;
    if (isOpen || !element) return;
    const flip = () => {
      if (element.hasAttribute("hidden"))
        element.setAttribute("hidden", "until-found");
    };
    if (!initial) {
      flip();
      return;
    }
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(flip, { timeout: 1500 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(flip, 0);
    return () => window.clearTimeout(id);
  }, [isOpen]);
  useEffect(() => {
    const element = body.current;
    if (!element) return;
    const reveal = () => goToStep(nodeId, { focus: false });
    element.addEventListener("beforematch", reveal);
    return () => element.removeEventListener("beforematch", reveal);
  }, [goToStep, nodeId]);
  if (!step) return null;
  return (
    <li
      id={step.anchor}
      data-timeline-step={nodeId}
      data-status={status}
      hidden={!visible.has(nodeId) || undefined}
      className="group/step relative grid scroll-mt-36 grid-cols-[2rem_minmax(0,1fr)] gap-x-3 pb-4 sm:grid-cols-[2.5rem_minmax(0,1fr)] sm:gap-x-4 lg:scroll-mt-24"
    >
      {/* Connector to the next step; hidden after the last one. */}
      <span
        aria-hidden
        className={cn(
          "absolute bottom-0 start-[15px] top-8 w-0.5 group-last/step:hidden sm:start-[19px] sm:top-10",
          status === "done" ? "bg-pk-accent" : "bg-pk-line",
        )}
      />
      <span
        aria-hidden
        data-step-number
        className={cn(
          "relative z-[1] mt-3 inline-flex size-8 items-center justify-center rounded-full text-sm font-semibold tabular-nums transition-colors duration-150 motion-reduce:transition-none sm:mt-2.5 sm:size-10 sm:text-base",
          status === "done" &&
            "border-2 border-pk-accent bg-pk-accent text-pk-accent-ink",
          status === "current" &&
            "border-2 border-pk-accent bg-pk-surface text-pk-accent-text",
          status === "todo" &&
            "border-2 border-pk-line-strong bg-pk-surface text-pk-ink-muted",
        )}
      >
        {status === "done" ? (
          <Check className="size-4 sm:size-5" strokeWidth={3} />
        ) : (
          step.number
        )}
      </span>
      <div
        className={cn(
          "min-w-0 rounded-pk-lg border bg-pk-surface transition-colors duration-150 motion-reduce:transition-none",
          status === "current" ? "border-pk-accent" : "border-pk-line",
        )}
      >
        <Heading className="m-0">
          <button
            id={nodeInputId(nodeId)}
            type="button"
            aria-expanded={isOpen}
            aria-controls={bodyId}
            onClick={() => toggleCard(nodeId)}
            className="flex min-h-[60px] w-full scroll-mt-36 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-pk-lg px-4 py-3 text-start hover:bg-pk-sunken/60 sm:flex-nowrap sm:px-5 lg:scroll-mt-24"
          >
            <span className="min-w-0 flex-1 basis-56">
              <span
                className={cn(
                  "block break-words text-lg font-semibold leading-snug tracking-tight",
                  status === "done" ? "text-pk-ink-muted" : "text-pk-ink",
                )}
                lang="en"
                dir="auto"
              >
                {step.title}
              </span>
              {meta ? (
                <span className="mt-0.5 block text-sm text-pk-ink-muted">
                  {meta}
                </span>
              ) : null}
            </span>
            {badge}
            <StatusPill status={status} />
            <ChevronDown
              aria-hidden
              className={cn(
                "size-5 shrink-0 text-pk-ink-muted transition-transform duration-150 motion-reduce:transition-none",
                isOpen && "rotate-180",
              )}
            />
          </button>
        </Heading>
        <div id={bodyId} ref={body} hidden={!isOpen} data-step-body>
          {/* Padding and border live inside: a closed `until-found` body
              keeps its box (content-visibility), so it must have none. */}
          <div className="space-y-4 border-t border-pk-line px-4 pb-5 pt-4 sm:px-5">
            {children}
            <MarkDoneButton nodeId={nodeId} title={step.title} />
          </div>
        </div>
      </div>
    </li>
  );
}

/**
 * "Mark as done" (solid) / "Mark as not done" (outline), replacing the
 * small unlabelled checkbox (prompt 66 4.7). Same save paths, limits and
 * error handling; the accessible name carries the step title.
 */
export function MarkDoneButton({
  nodeId,
  title,
}: {
  nodeId: string;
  title: string;
}) {
  const t = useTranslations("prepkit.detail.timeline");
  const { completed, busy, loading, markStep, steps, visible } = useProgress();
  const done = completed.has(nodeId);
  const inactive = busy || loading;
  // Prompt 71 P7.3: only the next step's button is the guide's target.
  const next = heroAction(
    steps.filter((step) => visible.has(step.id)).map((step) => step.id),
    completed,
  );
  const guided = !done && next.kind !== "none" && next.stepId === nodeId;
  return (
    <PkButton
      type="button"
      variant={done ? "secondary" : "primary"}
      className="w-full sm:w-auto"
      aria-disabled={inactive || undefined}
      aria-label={
        done ? t("markNotDoneNamed", { title }) : t("markDoneNamed", { title })
      }
      data-mark-step={nodeId}
      data-done={done ? "" : undefined}
      {...(guided ? guideTarget("roadmap.mark-done") : {})}
      onClick={() => {
        if (!inactive) markStep(nodeId, !done);
      }}
    >
      <Check aria-hidden />
      {done ? t("markNotDone") : t("markDone")}
    </PkButton>
  );
}

/**
 * Prompt 66 2.4: the hero's primary action. "Start: <first step>" with no
 * progress (also the server render), "Continue: <step>" part-way, "Review
 * the path" when every step is done. It opens and focuses that step. The
 * fixed width on larger screens keeps the label change from moving the
 * buttons beside it.
 */
export function ContinueButton({
  steps: stepList,
  className,
}: {
  steps?: { id: string; title: string }[];
  className?: string;
}) {
  const t = useTranslations("prepkit.detail.timeline");
  const { completed, steps, goToStep, visible } = useProgress();
  const list = (stepList ?? steps).filter((step) => visible.has(step.id));
  const action = heroAction(
    list.map((step) => step.id),
    completed,
  );
  if (action.kind === "none") return null;
  const title = list.find((step) => step.id === action.stepId)?.title ?? "";
  const step = () => (
    <bdi lang="en" dir="auto">
      {title}
    </bdi>
  );
  return (
    <PkButton
      type="button"
      size="lg"
      data-hero-action={action.kind}
      onClick={() => goToStep(action.stepId)}
      {...(action.kind !== "review" ? guideTarget("roadmap.continue") : {})}
      className={cn("w-full max-w-full sm:w-80", className)}
    >
      <span className="truncate">
        {action.kind === "review"
          ? t("review")
          : action.kind === "start"
            ? t.rich("start", { step })
            : t.rich("continue", { step })}
      </span>
    </PkButton>
  );
}

/** "Expand all / Collapse all" beside the "Your path" heading (4.8). */
export function ExpandAllToggle() {
  const t = useTranslations("prepkit.detail.timeline");
  const { open, setAll } = useProgress();
  return (
    <button
      type="button"
      onClick={() => setAll(!open.all)}
      data-expand-all={open.all ? "on" : "off"}
      className="inline-flex min-h-11 items-center rounded-pk px-2 text-sm font-medium text-pk-accent-text underline-offset-4 hover:underline"
    >
      {open.all ? t("collapseAll") : t("expandAll")}
    </button>
  );
}

function StatusDot({ status }: { status: StepStatus }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center rounded-full border-2",
        status === "done" && "border-pk-accent bg-pk-accent text-pk-accent-ink",
        status === "current" && "border-pk-accent",
        status === "todo" && "border-pk-line-strong",
      )}
    >
      {status === "done" ? (
        <Check className="size-2.5" strokeWidth={4} />
      ) : status === "current" ? (
        <span className="size-1.5 rounded-full bg-pk-accent" />
      ) : null}
    </span>
  );
}

/**
 * The step list for "On this page" and the mobile sheet (prompt 66 3.3,
 * 6.2): numbered steps grouped by top-level section, each a link with a
 * status dot and status text. Activating one opens and focuses the step.
 */
export function StepNav({
  onChoose,
  className,
}: {
  /** Runs before the jump, e.g. to close the sheet. */
  onChoose?: () => void;
  className?: string;
}) {
  const label = useStatusLabel();
  const { steps, groups, completed, current, active, goToStep, visible } =
    useProgress();
  const sectionTitle = new Map(groups.map((group) => [group.id, group.title]));
  let section: string | null | undefined;
  const items: ReactNode[] = [];
  let list: ReactNode[] = [];
  const flush = (key: string, title: string | null) => {
    if (!list.length) return;
    items.push(
      <li key={key}>
        {title ? (
          <p
            className="px-2 pb-1 pt-3 text-[13px] font-semibold text-pk-ink"
            lang="en"
            dir="auto"
          >
            {title}
          </p>
        ) : null}
        <ol>{list}</ol>
      </li>,
    );
    list = [];
  };
  for (const step of steps) {
    if (!visible.has(step.id)) continue;
    if (step.sectionId !== section) {
      flush(
        `s-${section ?? "root"}-${step.id}`,
        section ? (sectionTitle.get(section) ?? null) : null,
      );
      section = step.sectionId;
    }
    const status = stepStatus(step.id, completed, current);
    const isActive = active === step.id;
    list.push(
      <li key={step.id}>
        <a
          href={`#${step.anchor}`}
          aria-current={isActive ? "location" : undefined}
          data-step-link={step.id}
          onClick={(event) => {
            event.preventDefault();
            onChoose?.();
            window.history.replaceState(null, "", `#${step.anchor}`);
            goToStep(step.id);
          }}
          className={cn(
            "flex min-h-11 items-center gap-2.5 rounded-pk px-2 py-1.5 text-sm",
            isActive
              ? "bg-pk-sunken font-semibold text-pk-ink"
              : "text-pk-ink-muted hover:bg-pk-sunken hover:text-pk-ink",
          )}
        >
          <StatusDot status={status} />
          <span className="min-w-0 flex-1 break-words">
            <span className="tabular-nums">{step.number}.</span>{" "}
            <bdi lang="en" dir="auto">
              {step.title}
            </bdi>
            <span className="sr-only">{` (${label(status)})`}</span>
          </span>
        </a>
      </li>,
    );
  }
  flush(
    `s-${section ?? "root"}-end`,
    section ? (sectionTitle.get(section) ?? null) : null,
  );
  return <ol className={cn("space-y-0.5", className)}>{items}</ol>;
}

const StepSheet = dynamic(() => import("./roadmap-step-sheet"), {
  ssr: false,
});

/**
 * Prompt 66 6.1: below 1024px the sidebar becomes a bar that sticks under
 * the site header with "X of N", the bar and a "Steps" button that opens
 * the step sheet. The count here is visual; announcements come from the
 * provider's one live region.
 */
export function StickyProgress({
  total,
  className,
}: {
  total: number;
  /** Ignored; kept for prompt 64 callers. */
  watchId?: string;
  className?: string;
}) {
  const t = useTranslations("prepkit.detail.timeline");
  const { completed, loading } = useProgress();
  const state = useContext(StateContext);
  const [sheet, setSheet] = useState(false);
  // Loaded on the first press and kept mounted, so Radix can play the
  // close and hand focus back to the "Steps" button.
  const [sheetLoaded, setSheetLoaded] = useState(false);
  const stepsButton = useRef<HTMLButtonElement>(null);
  const done = completed.size;
  // A refused or failed save is also shown here, next to where a phone
  // reader is; the status slot in the card has already announced it.
  const problem = state?.notice?.tone === "error" ? state.notice.text : null;
  const { ratio } = progressPercent(done, total);
  return (
    <div
      data-mobile-progress
      className={cn(
        "sticky top-16 z-20 -mx-4 border-b border-pk-line bg-pk-canvas/95 px-4 py-2 supports-[backdrop-filter]:backdrop-blur-md sm:-mx-6 sm:px-6 lg:hidden",
        className,
      )}
    >
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1" aria-hidden>
          <p className="text-sm font-semibold tabular-nums text-pk-ink">
            {loading ? " " : t("stepsDone", { done, total })}
          </p>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-pk-line">
            <div
              className="h-full rounded-full bg-pk-accent motion-safe:transition-[width] motion-safe:duration-150"
              style={{ width: `${ratio * 100}%` }}
            />
          </div>
        </div>
        <PkButton
          type="button"
          variant="secondary"
          aria-haspopup="dialog"
          aria-expanded={sheet}
          data-steps-button
          ref={stepsButton}
          onClick={() => {
            setSheetLoaded(true);
            setSheet(true);
          }}
        >
          <ListOrdered aria-hidden />
          {t("stepsButton")}
        </PkButton>
      </div>
      {problem ? (
        <p aria-hidden className="mt-1 text-sm text-pk-danger" data-bar-error>
          {problem}
        </p>
      ) : null}
      {sheetLoaded ? (
        <StepSheet
          open={sheet}
          onOpenChange={setSheet}
          returnFocus={() => stepsButton.current?.focus()}
        />
      ) : null}
    </div>
  );
}

/** Exposes the step list to the lazily loaded sheet. */
export function useStepSheetContext() {
  return useProgress();
}

/**
 * The sidebar progress card (prompt 66 3.2): "Your progress", a large
 * "X of N steps", an 8px bar with an accessible name and value, then where
 * progress is saved, the save status, and any error that has a next step.
 */
export function ProgressSummary({
  locale,
  total,
  heading,
}: {
  locale: Locale;
  total: number;
  /** Card title shown at the start of the summary row. */
  heading?: ReactNode;
}) {
  const t = useTranslations("prepkit.detail.progress");
  const tl = useTranslations("prepkit.detail.timeline");
  const tState = useTranslations("prepkit.detail.actions.states");
  const { mode, completed, loading, path, starter } = useProgress();
  const state = useContext(StateContext);
  const signInHref = useSignInHref(locale);
  const starterDone = [...starter].filter((id) => completed.has(id)).length;
  const percentLabel = usePercentLabel();
  const done = completed.size;
  const { ratio } = progressPercent(done, total);
  const summary = t("summary", {
    done,
    total,
    percent: percentLabel(done, total),
  });
  const notice = state?.notice ?? null;
  return (
    <div className="flex flex-col gap-3">
      {heading}
      <GuestSyncOffer />
      {/* Below 1024px the sticky bar shows the count and bar instead. */}
      <p
        className="hidden text-2xl font-semibold tabular-nums tracking-tight text-pk-ink lg:block"
        data-progress-count
      >
        {loading ? t("loading") : tl("stepsDone", { done, total })}
      </p>
      {path === "starter" && !loading ? (
        <p className="text-sm text-pk-ink-muted" data-starter-progress>
          {tl("starterProgress", { done: starterDone, total: starter.size })}
        </p>
      ) : null}
      {/* The native element carries the value for assistive tech; the
          visible bar animates its width, which <progress> cannot. */}
      <progress
        className="sr-only"
        max={Math.max(total, 1)}
        value={done}
        aria-label={summary}
      />
      <div
        aria-hidden
        className="hidden h-2 overflow-hidden rounded-full bg-pk-line lg:block"
      >
        <div
          className="h-full rounded-full bg-pk-accent motion-safe:transition-[width] motion-safe:duration-150 motion-safe:ease-out"
          style={{ width: `${ratio * 100}%` }}
        />
      </div>
      {/* P1-30: one fixed-size slot for "Saving…", "Saved" and the error,
          so nothing below moves when it changes. */}
      <PkStatusSlot
        state={state?.saveState ?? "idle"}
        errorMessage={notice?.tone === "error" ? notice.text : undefined}
        wrap
        className="text-sm"
      />
      {mode === "guest" ? (
        <p className="text-sm text-pk-ink-muted">
          {t("guest")}{" "}
          <a
            href={signInHref}
            className="py-3 font-medium text-pk-accent-text underline underline-offset-4"
          >
            {tState("signInAction")}
          </a>
        </p>
      ) : null}
      {/* Prompt 70 P2-2: a member's save state is the status slot above,
          shown after a change; no standing "Saved to your account." line
          before anything was saved. */}
      {/* Only an error with a next step (sign in again, retry) adds a
          line; its text is already in the status slot. */}
      {notice?.tone === "error" &&
      ((notice.kind === "signIn" && signInHref) ||
        ((notice.kind === "retry" || notice.kind === "conflict") &&
          state?.retry)) ? (
        <ActionMessage
          notice={{ ...notice, text: "" }}
          signInHref={signInHref}
          onRetry={state?.retry ?? undefined}
          className="min-h-0"
        />
      ) : null}
    </div>
  );
}

/**
 * Prompt 66 4.5: one expand control per resource row. The panel (why it is
 * listed, summary, source, license, author) is server-rendered and stays
 * in the HTML while closed.
 */
export function ResourceDisclosure({
  panelId,
  title,
  children,
}: {
  panelId: string;
  title: string;
  children: ReactNode;
}) {
  const t = useTranslations("prepkit.detail.timeline");
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-1 rounded-pk px-3 text-sm font-medium text-pk-ink-muted hover:bg-pk-raised hover:text-pk-ink"
      >
        <span>{t("details")}</span>
        <span className="sr-only">
          {": "}
          <span lang="en">{title}</span>
        </span>
        <ChevronDown
          aria-hidden
          className={cn(
            "size-4 transition-transform duration-150 motion-reduce:transition-none",
            open && "rotate-180",
          )}
        />
      </button>
      <div
        id={panelId}
        hidden={!open}
        data-resource-details
        className="order-last basis-full"
      >
        <div className="space-y-1.5 px-4 pb-3 text-sm text-pk-ink-muted">
          {children}
        </div>
      </div>
    </>
  );
}

/**
 * Prompt 68: "Starter path / Full path", a native radio group inside the
 * progress provider. The step list, step nav, mobile sheet and hero chips
 * follow it; the change is announced through the provider's one polite
 * region and focus stays on the radio. Completed steps always stay visible.
 * Without scripts it is hidden and the full path renders with its badges.
 */
export function StarterPathToggle({ hint }: { hint?: string }) {
  const t = useTranslations("prepkit.detail.timeline");
  const { path, setPath, starter } = useProgress();
  if (!starter.size) return null;
  const option = (value: RoadmapPath, label: string) => (
    <label
      className={cn(
        "relative inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-pk px-4 text-sm font-medium has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-pk-focus",
        path === value
          ? "bg-pk-accent text-pk-accent-ink"
          : "text-pk-ink hover:bg-pk-sunken",
      )}
    >
      <input
        type="radio"
        name="roadmap-path"
        value={value}
        checked={path === value}
        onChange={() => setPath(value)}
        className="sr-only"
        data-path-option={value}
      />
      {label}
    </label>
  );
  return (
    <fieldset className="space-y-2" data-starter-toggle>
      <legend className="sr-only">{t("pathLegend")}</legend>
      <div className="inline-flex flex-wrap gap-1 rounded-pk-lg border border-pk-line bg-pk-surface p-1">
        {option("starter", t("starterPath"))}
        {option("full", t("fullPath"))}
      </div>
      {hint && path === "starter" ? (
        <p
          className="max-w-pk-prose text-sm text-pk-ink-muted"
          data-starter-hint
        >
          {hint}
        </p>
      ) : null}
    </fieldset>
  );
}

export type PathChipLabels = { steps: string; hours: string | null };

/**
 * Prompt 68: the hero's step and hour chips for the active path. Labels are
 * formatted on the server from the step data; the full path is the server
 * render.
 */
export function PathChips({
  full,
  starter,
  className,
}: {
  full: PathChipLabels;
  starter: PathChipLabels | null;
  className: string;
}) {
  const { path } = useProgress();
  const labels = path === "starter" && starter ? starter : full;
  return (
    <>
      <li className={className} data-chip="steps" data-chip-path={path}>
        <ListChecks aria-hidden />
        {labels.steps}
      </li>
      {labels.hours !== null ? (
        <li className={className} data-chip="hours" data-chip-path={path}>
          <Clock aria-hidden />
          {labels.hours}
        </li>
      ) : null}
    </>
  );
}

/**
 * Prompt 68: a section on the path. It hides while the starter path shows
 * none of its steps; its server-rendered heading and steps stay in the HTML.
 */
export function TimelineGroupItem({
  nodeId,
  stepIds,
  count,
  className,
  children,
}: {
  nodeId: string;
  stepIds: string[];
  count: number;
  className?: string;
  children: ReactNode;
}) {
  const { visible } = useProgress();
  const shown = stepIds.some((id) => visible.has(id));
  return (
    <li
      className={className}
      data-roadmap-group={nodeId}
      data-count={count}
      hidden={!shown || undefined}
    >
      {children}
    </li>
  );
}
