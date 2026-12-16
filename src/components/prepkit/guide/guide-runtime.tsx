"use client";

// Prompt 71 P7.2: the live guide's runtime (ported from Pulsy `components/guide/guide-runtime.tsx`): mounted once,
// lazily, inside the member's pages. It holds the reducer's state, feeds it what the page shows and what the person
// does, performs what a transition asks, and draws the dim bands, the ring and the cards. The DOM work runs only while
// a guide runs; with none it listens to nothing.
//
// Radix coexistence: the dim bands and the ring are a decorative layer on `body`. The card stands in its own host,
// which moves into the step's own dialog or sheet (inside its focus scope) and back to `body`; the card is
// `position: fixed` over the viewport. A window the step does not belong to (a question, the palette, a dialog no step
// opened) pauses the guide: no card, no dim, no focus taken, one polite sentence. Every overlay's content ignores a
// press on the layer (`keepOpenForGuide`, `data-guide-layer`).
//
// BYOK: nothing inside `data-guide-hands-off` (the provider key area) is ever focused, read, filled or pressed by the
// guide; `dom.ts` refuses it at every entry point.
import { useLocale, useTranslations } from "next-intl";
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
import { createPortal } from "react-dom";

import {
  setGuideBusy,
  takeGuideRequest,
  useGuideRequest,
} from "@/lib/prepkit/guide/bridge";
import {
  GUIDE_LAYER_SELECTOR,
  OPEN_POPUP_SELECTOR,
  boxOf,
  bringIntoView,
  chromeBoxes,
  closeLeftoverPopups,
  closeTopWindowForPerson,
  findTarget,
  focusQuietly,
  focusableIn,
  isGuideEvent,
  keepClearOf,
  litBoxesOf,
  observeTargets,
  pageIsArriving,
  pressChainForPerson,
  sameBox,
  targetControlDisabled,
  toastBox,
  topWindow,
  valueHolds,
  watchPage,
  windowOf,
} from "@/lib/prepkit/guide/dom";
import {
  LIVE_GUIDE_IDLE,
  type LiveGuideEffect,
  type LiveGuideEvent,
  type LiveGuideObservation,
  type LiveGuideRun,
  type LiveGuideState,
  liveGuideAwayAction,
  liveGuideButtonsOf,
  liveGuideIsRunning,
  liveGuideOpenersOf,
  liveGuideReduce,
  liveGuideShownTarget,
  liveGuideStepCount,
  liveGuideStepCovered,
  liveGuideStepStands,
  resolveLiveGuideStep,
} from "@/lib/prepkit/guide/engine";
import {
  GUIDE_LAUNCHER_ID,
  listenToGuideSignals,
} from "@/lib/prepkit/guide/entry";
import { liveGuideTakesFocus } from "@/lib/prepkit/guide/focus";
import type { GuideStartSource, LiveGuideId } from "@/lib/prepkit/guide/ids";
import type { GuideLocation } from "@/lib/prepkit/guide/location";
import { nextGuideAfter } from "@/lib/prepkit/guide/next";
import {
  type Box,
  CARD_GAP,
  CARD_MARGIN,
  type Size,
  cardBand,
  centreCard,
  cutoutBox,
  dimAround,
  fitCutout,
  placeCardKept,
  sheetDock,
  unionBox,
} from "@/lib/prepkit/guide/place";
import {
  readGuideRun,
  readGuideStoppedAddresses,
  writeGuideRun,
  writeGuideStopped,
} from "@/lib/prepkit/guide/storage";
import {
  type LiveGuideTarget,
  liveGuideSelector,
  liveGuideTargetKind,
} from "@/lib/prepkit/guide/targets";
import { GUIDE_MARKUP, firstControl } from "@/lib/prepkit/guide/text";
import { guideTopicById } from "@/lib/prepkit/guide/topics";
import {
  LIVE_GUIDE_FOCUS_RECLAIM_MS,
  LIVE_GUIDE_LOST_AFTER_MS,
  LIVE_GUIDE_SETTLE_MS,
  LIVE_GUIDE_SIGNALS,
  type LiveGuide,
  type LiveGuideSignal,
  type LiveGuideStep,
  type LiveGuideValuePredicate,
} from "@/lib/prepkit/guide/types";

import {
  GuideAwayCard,
  type GuideCardMode,
  GuideDoneCard,
  GuideStepCard,
  GuideStoppedNote,
} from "./guide-cards";

/** `(max-width: 767px)`: a phone's card is docked as a sheet. */
function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia(query).matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/** The custom property a phone's card docked at the bottom publishes on `<html>`: its height. */
export const GUIDE_SHEET_HEIGHT_PROPERTY = "--guide-sheet-height";
/** Where a phone's card is docked and how tall it is, for the notifications: they stand next to it, never on it. */
export const GUIDE_SHEET_DOCK_ATTRIBUTE = "data-guide-sheet";
export const GUIDE_SHEET_SIZE_PROPERTY = "--guide-sheet-size";

export interface GuideText {
  title: (guide: LiveGuideId) => string;
  /** The done card's line, controls marked `<ui>…</ui>`; `null` when the topic has none. */
  result: (guide: LiveGuideId) => string | null;
  /** A step's title and sentence (controls marked `<ui>…</ui>`). */
  step: (
    guide: LiveGuideId,
    step: LiveGuideStep,
  ) => { title: string; text: string };
  /** The page's own name for a step's screen (the away card names it), by the step's route. */
  screen?: (route: string | undefined) => string | null;
  /** An opener's label, as the control prints it ("Filters"). */
  opener?: (target: LiveGuideTarget) => string | null;
}

export interface GuideApi {
  state: LiveGuideState;
  startGuide: (
    guide: LiveGuideId,
    options: { source: GuideStartSource; fromStep?: number },
  ) => void;
  stopGuide: () => void;
  openPicker: () => void;
  closePicker: () => void;
}

const Context = createContext<GuideApi | null>(null);

export function useGuideApi(): GuideApi | null {
  return useContext(Context);
}

export interface GuideRuntimeProps {
  guides: Readonly<Partial<Record<LiveGuideId, LiveGuide>>>;
  text: GuideText;
  userId: string;
  location: GuideLocation;
  /** Goes to an address: a PrepKit path without its locale, with only `panel` and `tab`. */
  navigate: (to: string) => void;
  fullGuideHref: (guide: LiveGuideId) => string | null;
  onEffect?: (effect: LiveGuideEffect) => void;
  onCompleted?: (guide: LiveGuideId) => void;
  /** The guides the account finished (saved preference): the done card never offers one of them next. */
  completed?: readonly LiveGuideId[];
  picker?: (api: GuideApi) => ReactNode;
  pageBusy?: () => boolean;
  lostAfterMs?: number;
  settleAfterMs?: number;
  children?: ReactNode;
}

function valuesOf(
  guide: LiveGuide | undefined,
  step: number | undefined,
): { target: LiveGuideTarget; valid: LiveGuideValuePredicate }[] {
  if (!guide || step === undefined) return [];
  const out: { target: LiveGuideTarget; valid: LiveGuideValuePredicate }[] = [];
  const at = new Set([step - 1, step]);
  // The texts the step needs: resuming checks they are still there (ticket 12).
  const needs = guide.steps[step]?.needs ?? [];
  for (const id of needs)
    at.add(guide.steps.findIndex((other) => other.id === id));
  for (const index of at) {
    const one = guide.steps[index];
    if (one?.target && one.advanceOn.type === "value")
      out.push({ target: one.target, valid: one.advanceOn.valid });
  }
  return out;
}

function observe(
  location: GuideLocation,
  guide?: LiveGuide,
  step?: number,
): LiveGuideObservation {
  return { location, ...observeTargets(valuesOf(guide, step)) };
}

const viewport = (): Size => ({
  width: window.innerWidth,
  height: window.innerHeight,
});

function restored(
  userId: string,
  guides: GuideRuntimeProps["guides"],
): LiveGuideState {
  const run = readGuideRun(userId);
  const guide = run ? guides[run.guide] : undefined;
  // A stored step past the guide's end is malformed and ignored (decision 3).
  if (!run || !guide || run.step >= guide.steps.length) return LIVE_GUIDE_IDLE;
  const step = run.step;
  // A reload resumes the same step, kept as it was left; it was counted as seen before the reload.
  return {
    status: "running",
    guide: run.guide,
    step,
    source: run.source,
    held: true,
    resumed: true,
    holdEnd: null,
    seen: [step],
    addresses: run.addresses ?? {},
  };
}

/**
 * The card's own host: on `body`, or inside the step's own dialog or sheet (`into`) so it is in that window's focus
 * scope. It never takes room there: the card inside is `position: fixed` over the viewport. Removed with the guide.
 */
function useCardHost(
  active: boolean,
  into: HTMLElement | null,
): HTMLElement | null {
  const [host] = useState(() => {
    if (typeof document === "undefined") return null;
    const element = document.createElement("div");
    element.dataset.guideLayer = "";
    element.dataset.guideCardHost = "";
    // Like the toast host: a modal opening hides everything outside it (Radix `hideOthers`), but never an `[aria-live]`
    // element or what is inside one. `off` announces nothing itself; the polite region inside says each step once.
    element.setAttribute("aria-live", "off");
    return element;
  });
  useLayoutEffect(() => {
    if (!host || !active) return undefined;
    const target = into?.isConnected ? into : document.body;
    // Last in its window: never before the window's own title and description in reading order. Moving a node
    // blurs what is focused inside it: the focus stays on the card's control the person was on.
    if (host.parentElement !== target) {
      const focused =
        document.activeElement instanceof HTMLElement &&
        host.contains(document.activeElement)
          ? document.activeElement
          : null;
      target.append(host);
      if (focused?.isConnected && document.activeElement !== focused)
        focusQuietly(focused);
    }
    return undefined;
  }, [host, active, into]);
  useEffect(() => {
    if (!host || !active) return undefined;
    // The window it stood in closed (its subtree left the document): back to `body` at once.
    const observer = new MutationObserver(() => {
      if (
        !host.isConnected ||
        (host.parentElement !== document.body &&
          !host.parentElement?.closest('[data-state="open"]'))
      )
        document.body.append(host);
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-state"],
    });
    return () => {
      observer.disconnect();
      host.remove();
    };
  }, [host, active]);
  return host;
}

export function GuideRuntime({
  guides,
  text,
  userId,
  location,
  navigate,
  fullGuideHref,
  onEffect,
  onCompleted,
  completed,
  picker,
  pageBusy,
  lostAfterMs = LIVE_GUIDE_LOST_AFTER_MS,
  settleAfterMs = LIVE_GUIDE_SETTLE_MS,
  children,
}: GuideRuntimeProps) {
  const t = useTranslations("prepkit.guide");
  const rtl = useLocale() === "ar";
  const phone = useMediaQuery("(max-width: 767px)");
  const [state, setState] = useState<LiveGuideState>(() =>
    restored(userId, guides),
  );
  const stateRef = useRef(state);
  const live = useRef({
    guides,
    location,
    navigate,
    onEffect,
    onCompleted,
    pageBusy,
    userId,
    text,
  });
  live.current = {
    guides,
    location,
    navigate,
    onEffect,
    onCompleted,
    pageBusy,
    userId,
    text,
  };

  const running = liveGuideIsRunning(state) ? state : null;
  const guide = running ? guides[running.guide] : undefined;
  const step = running && guide ? guide.steps[running.step] : undefined;

  // What "Do it for me" opened in this run, so an end closes it again (ticket 6): the popups (menus, the palette)
  // and the dialog or sheet, closed only through its own close control (a changed draft still asks).
  const openedByGuide = useRef<{ popup: boolean; window: HTMLElement | null }>({
    popup: false,
    window: null,
  });
  // The step's own control cannot be pressed yet: "Do it for me" is shown disabled until it can.
  const [doWaits, setDoWaits] = useState(false);
  const shownRef = useRef<LiveGuideTarget | null>(null);
  const card = useRef<HTMLDivElement | null>(null);

  const closeWhatGuideOpened = useCallback(() => {
    const opened = openedByGuide.current;
    openedByGuide.current = { popup: false, window: null };
    if (opened.popup) closeLeftoverPopups();
    if (
      opened.window?.isConnected &&
      opened.window.getAttribute("data-state") === "open" &&
      topWindow() === opened.window
    )
      closeTopWindowForPerson();
  }, []);

  /** Every end the person did not choose as "done" says so, with a way back: the stopped note. */
  const [stopped, setStopped] = useState<{
    guide: LiveGuideId;
    at: number;
  } | null>(null);
  const offerResume = useCallback((guideId: LiveGuideId, stepIndex: number) => {
    setStopped({ guide: guideId, at: stepIndex });
  }, []);
  useEffect(() => {
    if (!stopped) return undefined;
    const timer = window.setTimeout(() => setStopped(null), 10_000);
    return () => window.clearTimeout(timer);
  }, [stopped]);

  const dispatchRef = useRef<((event: LiveGuideEvent) => void) | null>(null);
  const dispatch = useCallback(
    (event: LiveGuideEvent) => {
      const before = stateRef.current;
      const { state: next, effects } = liveGuideReduce(before, event);
      stateRef.current = next;
      if (next !== before) setState(next);
      const user = live.current.userId;
      for (const effect of effects) {
        if (effect.type === "do") {
          // The engine asks only for a `nav`, `tab` or `open` target; `selectTargetForPerson` refuses any other.
          if (effect.action === "click-target") {
            const shown = shownRef.current;
            const current =
              event.type === "do" && liveGuideIsRunning(before)
                ? (event.guide.steps[before.step] ?? null)
                : null;
            const fromCard =
              document.activeElement instanceof Node &&
              Boolean(card.current?.contains(document.activeElement));
            // The person pressed the card: the focus stays with the card, not where the press sent it (a drawer
            // focusing its first link once its entrance ends, a closing sheet giving it back to the page). Until
            // the person presses or types, within the reclaim time, it comes back.
            const holdCardFocus = () => {
              if (!fromCard) return;
              const started = performance.now();
              let person = false;
              const acted = (event: Event) => {
                if (!isGuideEvent(event)) person = true;
              };
              document.addEventListener("keydown", acted, true);
              document.addEventListener("pointerdown", acted, true);
              const keep = () => {
                const element = card.current;
                const active = document.activeElement;
                const done =
                  person ||
                  !element?.isConnected ||
                  performance.now() - started > LIVE_GUIDE_FOCUS_RECLAIM_MS;
                if (done) {
                  document.removeEventListener("keydown", acted, true);
                  document.removeEventListener("pointerdown", acted, true);
                  return;
                }
                const inCard =
                  active instanceof Node && element.contains(active);
                const inField =
                  active instanceof Element &&
                  active.matches(
                    "input, textarea, select, [contenteditable='true']",
                  );
                if (!inCard && !inField) focusQuietly(element);
                window.requestAnimationFrame(keep);
              };
              keep();
            };
            // The step's control is behind a window an earlier step opened (the phone's Filters sheet, the
            // Notifications sheet): close it, and once the page shows the control, press it too — one press, as for
            // an opener chain (the walk found a second press needed).
            if (
              shown === null &&
              current &&
              liveGuideIsRunning(before) &&
              before.covered &&
              closeTopWindowForPerson()
            ) {
              holdCardFocus();
              const stepAt = before.step;
              const ownGuide = event.type === "do" ? event.guide : null;
              // A slow page (a list loading after the panel closed) gets a few seconds; after that the person presses again.
              const until = performance.now() + 5000;
              const pressWhenShown = () => {
                const now = stateRef.current;
                if (
                  !ownGuide ||
                  !liveGuideIsRunning(now) ||
                  now.guide !== ownGuide.id ||
                  now.step !== stepAt
                )
                  return;
                if (shownRef.current !== null && !now.covered) {
                  dispatchRef.current?.({ type: "do", guide: ownGuide });
                  return;
                }
                if (performance.now() < until)
                  window.requestAnimationFrame(pressWhenShown);
              };
              window.requestAnimationFrame(pressWhenShown);
              continue;
            }
            const openers = current ? liveGuideOpenersOf(current) : [];
            const at = shown ? openers.indexOf(shown) : -1;
            // Decision 9: the whole opener chain in one press — open the menu, wait for the item, select it.
            const chain =
              at >= 0
                ? [...openers.slice(0, at + 1).reverse(), effect.target]
                : [effect.target];
            if (chain.length > 1 || openers.length > 0)
              openedByGuide.current.popup = true;
            const windowsBefore = topWindow();
            // Two frames after the press: the window it opened has mounted by then (read at once, the dialog a
            // "New template" press opens was not there yet, and the guide did not know it had opened it).
            const twoFrames = () =>
              new Promise<void>((resolve) =>
                window.requestAnimationFrame(() =>
                  window.requestAnimationFrame(() => resolve()),
                ),
              );
            void pressChainForPerson(chain)
              .then(twoFrames)
              .then(() => {
                const now = topWindow();
                if (now && now !== windowsBefore)
                  openedByGuide.current.window = now;
                // Two frames: the card's host has moved into the window the press opened by then.
                holdCardFocus();
              });
          } else live.current.navigate(effect.to);
          continue;
        }
        if (effect.type === "go") {
          live.current.navigate(effect.to);
          continue;
        }
        if (effect.type === "started")
          writeGuideStopped(user, effect.guide, null);
        if (effect.type === "stopped") {
          const at = effect.step - 1;
          writeGuideStopped(
            user,
            effect.guide,
            effect.paused ? at : at > 0 ? at : null,
            liveGuideIsRunning(before) ? before.addresses : undefined,
          );
        }
        if (effect.type === "completed") {
          writeGuideStopped(user, effect.guide, null);
          live.current.onCompleted?.(effect.guide);
        }
        live.current.onEffect?.(effect);
      }
      // "I'll do it later" moved past the work of a window this guide opened (the key's dialog) to a step whose control
      // stands outside it: the guide closes that window as the person would, by its close button (a typed draft still
      // gets the window's own discard question). Left open, it would be a window over the next step and pause the guide
      // with nothing on screen (ticket 11, found by the evidence run).
      if (
        event.type === "later" &&
        liveGuideIsRunning(before) &&
        liveGuideIsRunning(next) &&
        next.step !== before.step
      ) {
        const opened = openedByGuide.current.window;
        const following = event.guide.steps[next.step];
        const holds = (name: LiveGuideTarget | undefined) => {
          const found = name ? findTarget(name) : null;
          return Boolean(found && opened?.contains(found));
        };
        if (
          opened?.isConnected &&
          opened.getAttribute("data-state") === "open" &&
          topWindow() === opened &&
          following &&
          ![following.target, ...liveGuideOpenersOf(following)].some(holds)
        ) {
          openedByGuide.current = { ...openedByGuide.current, window: null };
          closeTopWindowForPerson();
        }
      }
      if (!liveGuideIsRunning(next) && liveGuideIsRunning(before)) {
        if (next.status !== "done" || next.paused) closeWhatGuideOpened();
      }
    },
    [closeWhatGuideOpened],
  );
  dispatchRef.current = dispatch;

  // The device remembers the running guide and its step, so a reload resumes it.
  useEffect(() => {
    if (liveGuideIsRunning(state))
      writeGuideRun(userId, {
        guide: state.guide,
        step: state.step,
        source: state.source,
        addresses: state.addresses,
      });
    else writeGuideRun(userId, null);
    setGuideBusy(state.status !== "idle");
  }, [state, userId]);
  useEffect(() => () => setGuideBusy(false), []);
  // A page said a write succeeded (`guideDid` in a mutation's `onSuccess`): it ends a commit step that waits for it.
  useEffect(() => {
    listenToGuideSignals((said) => {
      if (!(LIVE_GUIDE_SIGNALS as readonly string[]).includes(said)) return;
      const now = stateRef.current;
      const definition = liveGuideIsRunning(now)
        ? live.current.guides[now.guide]
        : undefined;
      if (definition)
        dispatch({
          type: "signal",
          guide: definition,
          signal: said as LiveGuideSignal,
        });
    });
    return () => listenToGuideSignals(null);
  }, [dispatch]);

  // Where the focus was before the guide took it; a stop gives it back to the step's target, else there, else the launcher.
  const focusBefore = useRef<HTMLElement | null>(null);
  // The launcher is drawn again only once the bridge hears the guide is idle (a render later): wait a few frames for it.
  const focusLauncher = useCallback(() => {
    let frames = 0;
    const attempt = () => {
      const launcher = document.getElementById(GUIDE_LAUNCHER_ID);
      if (launcher) focusQuietly(launcher);
      else {
        frames += 1;
        if (frames < 30) window.requestAnimationFrame(attempt);
      }
    };
    window.requestAnimationFrame(attempt);
  }, []);
  const giveFocusBack = useCallback(
    (toLauncher = false) => {
      window.setTimeout(() => {
        const before = focusBefore.current;
        focusBefore.current = null;
        if (toLauncher) return focusLauncher();
        const shown = shownRef.current ? findTarget(shownRef.current) : null;
        const into = shown
          ? shown.matches(
              "a[href], button, input, select, textarea, [tabindex]",
            )
            ? shown
            : focusableIn(shown)[0]
          : undefined;
        const to = into ?? (before?.isConnected ? before : null);
        if (to) focusQuietly(to);
        else focusLauncher();
      }, 0);
    },
    [focusLauncher],
  );

  /** The one stop (decision 6): at once, no question; a toast offers "Continue from step {n}". */
  const stopNow = useCallback(() => {
    const now = stateRef.current;
    dispatch({ type: "stop" });
    giveFocusBack();
    if (liveGuideIsRunning(now)) offerResume(now.guide, now.step);
  }, [dispatch, giveFocusBack, offerResume]);

  const apiRef = useRef<GuideApi | null>(null);
  const api = useMemo<GuideApi>(
    () => ({
      state,
      startGuide: (id, options) => {
        const definition = live.current.guides[id];
        if (!definition) return;
        if (
          !liveGuideIsRunning(stateRef.current) &&
          document.activeElement instanceof HTMLElement &&
          !document.activeElement.closest(
            "[data-guide-layer], [data-guide-picker]",
          )
        )
          focusBefore.current = document.activeElement;
        // Ticket 6: what closes without loss (a menu, a popover, the palette) closes before the guide starts.
        closeLeftoverPopups({ palette: true });
        openedByGuide.current = { popup: false, window: null };
        setStopped(null);
        const addresses =
          options.fromStep !== undefined
            ? readGuideStoppedAddresses(live.current.userId, id)
            : undefined;
        dispatch({
          type: "start",
          guide: definition,
          source: options.source,
          fromStep: options.fromStep,
          addresses,
          observation: {
            ...observe(
              live.current.location,
              definition,
              options.fromStep ?? 0,
            ),
            settled: !pageIsArriving(),
          },
        });
      },
      stopGuide: stopNow,
      openPicker: () => dispatch({ type: "open-picker" }),
      closePicker: () => {
        dispatch({ type: "close-picker" });
        focusLauncher();
      },
    }),
    [state, dispatch, stopNow, focusLauncher],
  );
  apiRef.current = api;

  // What the app asked for through the bridge (the launcher, the search, the checklist, a deep link, Help).
  const request = useGuideRequest();
  useEffect(() => {
    if (!request) return;
    const taken = takeGuideRequest();
    if (!taken) return;
    if (taken.type === "pick") api.openPicker();
    else
      api.startGuide(taken.guide, {
        source: taken.source,
        fromStep: taken.fromStep,
      });
  }, [request, api]);

  // ─── The page: what is on it, where the target is ────────────────────────
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [toastAt, setToastAt] = useState<Box | null>(null);
  const [opened, setOpened] = useState<Box | null>(null);
  const [frame, setFrame] = useState<Box | null>(null);
  const [nextBox, setNextBox] = useState<Box | null>(null);
  // The window on top that is not the step's own: the guide pauses under it (decision 3).
  const [foreign, setForeign] = useState<HTMLElement | null>(null);
  // The step's own window, where the card's host stands.
  const [ownWindow, setOwnWindow] = useState<HTMLElement | null>(null);
  const refs = useRef({
    box: null as Box | null,
    toast: null as Box | null,
    opened: null as Box | null,
    frame: null as Box | null,
    next: null as Box | null,
  });
  const lostTimer = useRef<number | null>(null);
  const runningGuide = running?.guide;
  const runningStep = running?.step;
  const locationKey = `${location.pathname}?${location.panel ?? ""}&${location.tab ?? ""}`;

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-finds the step's elements when the step or the page changes; the rest is read from refs.
  useEffect(() => {
    if (!guide || runningGuide === undefined) {
      setTarget(null);
      setBox(null);
      setFrame(null);
      setOpened(null);
      setNextBox(null);
      setForeign(null);
      setOwnWindow(null);
      refs.current = {
        box: null,
        toast: null,
        opened: null,
        frame: null,
        next: null,
      };
      return undefined;
    }
    const clearLost = () => {
      if (lostTimer.current !== null) window.clearTimeout(lostTimer.current);
      lostTimer.current = null;
    };
    const readNow = (): { now: LiveGuideRun; definition: LiveGuide } | null => {
      const now = stateRef.current;
      if (!liveGuideIsRunning(now)) return null;
      const definition = live.current.guides[now.guide];
      return definition ? { now, definition } : null;
    };
    const setLit = (
      element: HTMLElement | null,
      current: LiveGuideStep | undefined,
      following: LiveGuideStep | undefined,
    ) => {
      const next = element ? boxOf(element) : null;
      if (!sameBox(refs.current.box, next)) {
        refs.current.box = next;
        setBox(next);
      }
      const lit =
        element && current
          ? litBoxesOf(element, { popups: current.allowOutside === true })
          : { window: null, popups: [] };
      if (!sameBox(refs.current.frame, lit.window)) {
        refs.current.frame = lit.window;
        setFrame(lit.window);
      }
      const popups = unionBox(lit.popups);
      if (!sameBox(refs.current.opened, popups)) {
        refs.current.opened = popups;
        setOpened(popups);
      }
      const nextElement =
        following?.target && following.target !== current?.target
          ? findTarget(following.target)
          : null;
      const nextAt = nextElement ? boxOf(nextElement) : null;
      if (!sameBox(refs.current.next, nextAt)) {
        refs.current.next = nextAt;
        setNextBox(nextAt);
      }
    };
    // The away card ("missing") once the step's part has not come for `lostAfterMs` on its own screen.
    const armLost = () => {
      if (lostTimer.current !== null) return;
      lostTimer.current = window.setTimeout(function fire() {
        lostTimer.current = null;
        const read = readNow();
        if (!read || read.now.status !== "running") return;
        const resolved = resolveLiveGuideStep(read.definition, read.now, {
          ...observe(live.current.location, read.definition, read.now.step),
          settled: true,
        });
        if (resolved.kind !== "stay" || !resolved.wait) return;
        // A page still arriving or still reading is not missing anything yet.
        if (pageIsArriving() || live.current.pageBusy?.())
          lostTimer.current = window.setTimeout(fire, lostAfterMs);
        else dispatch({ type: "lost" });
      }, lostAfterMs);
    };
    let missing: { key: string; since: number } | null = null;
    let settleTimer: number | null = null;
    const clearSettle = () => {
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = null;
    };
    const lookAgain = () => {
      if (settleTimer !== null) return;
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        look();
      }, settleAfterMs + 1);
    };
    const look = () => {
      const before = readNow();
      if (!before) return;
      const seen = observe(
        live.current.location,
        before.definition,
        before.now.step,
      );
      const standing = before.definition.steps[before.now.step];
      let settled = true;
      const covered =
        standing !== undefined && liveGuideStepCovered(standing, seen);
      if (standing && !liveGuideStepStands(standing, seen) && !covered) {
        const key = `${before.now.guide}:${before.now.step}`;
        if (missing?.key !== key) {
          missing = { key, since: Date.now() };
          clearSettle();
          lookAgain();
        }
        settled =
          Date.now() - missing.since >= settleAfterMs &&
          !pageIsArriving() &&
          !live.current.pageBusy?.();
        if (!settled) lookAgain();
      } else {
        missing = null;
        clearSettle();
      }
      const observation: LiveGuideObservation = { ...seen, settled };
      dispatch({ type: "observe", guide: before.definition, observation });
      const after = readNow();
      if (!after) return;
      const current = after.definition.steps[after.now.step];
      if (!current) return;
      const resolved =
        after.now.status === "running"
          ? resolveLiveGuideStep(after.definition, after.now, {
              ...observe(
                live.current.location,
                after.definition,
                after.now.step,
              ),
              settled,
            })
          : null;
      if (resolved?.kind === "stay" && resolved.wait) armLost();
      else clearLost();
      const shown =
        after.now.status === "running" &&
        !after.now.covered &&
        liveGuideStepStands(current, observation)
          ? liveGuideShownTarget(current, observation)
          : null;
      const element = shown ? findTarget(shown) : null;
      shownRef.current = shown;
      setTarget((previous) => (previous === element ? previous : element));
      setDoWaits(
        Boolean(
          element &&
            shown === current.target &&
            current.nextAction === "click-target" &&
            targetControlDisabled(element),
        ),
      );
      setLit(element, current, after.definition.steps[after.now.step + 1]);
      // Decision 3: a window on top that does not hold the step's control pauses the guide.
      const top = topWindow();
      // The step's own window: the one its control stands in, or the one an opener of the step stands in (a menu
      // opened from the phone's drawer is that drawer's); a popup over the top window belongs to it.
      const ownOf = (at: HTMLElement): HTMLElement | null => {
        const direct = windowOf(at);
        if (direct) return direct;
        for (const opener of liveGuideOpenersOf(current)) {
          const found = findTarget(opener);
          const within = found ? windowOf(found) : null;
          if (within) return within;
        }
        return at.closest(OPEN_POPUP_SELECTOR) ? top : null;
      };
      // A window this run led to (opened by "Do it for me", or holding an earlier step's control: the phone's Filters
      // sheet) is the guide's own while the next step's control stands behind it: the card stays in it and "Do it
      // for me" closes it. Only a window the person opened pauses the guide (decision 3).
      const ledTo = (pane: HTMLElement) =>
        pane === openedByGuide.current.window ||
        after.definition.steps.slice(0, after.now.step).some((earlier) => {
          const found = earlier.target ? findTarget(earlier.target) : null;
          return Boolean(found && pane.contains(found));
        });
      const own = element
        ? ownOf(element)
        : after.now.status === "running" &&
            after.now.covered &&
            top &&
            ledTo(top)
          ? top
          : null;
      const pausing = top !== null && top !== own ? top : null;
      setForeign((previous) => (previous === pausing ? previous : pausing));
      setOwnWindow((previous) => (previous === own ? previous : own));
    };
    look();
    const unwatch = watchPage(look);
    // A target also moves without a change of the tree (a sheet sliding in): its box is read each frame.
    let animation = 0;
    const follow = () => {
      if (!document.hidden) {
        const read = readNow();
        const current =
          read && read.now.status === "running"
            ? read.definition.steps[read.now.step]
            : undefined;
        const element =
          current && shownRef.current ? findTarget(shownRef.current) : null;
        if (element || refs.current.box)
          setLit(element, current, read?.definition.steps[read.now.step + 1]);
        const toastNow = toastBox();
        if (!sameBox(refs.current.toast, toastNow)) {
          refs.current.toast = toastNow;
          setToastAt(toastNow);
        }
      }
      animation = window.requestAnimationFrame(follow);
    };
    animation = window.requestAnimationFrame(follow);
    return () => {
      unwatch();
      clearLost();
      clearSettle();
      window.cancelAnimationFrame(animation);
    };
  }, [
    guide,
    runningGuide,
    runningStep,
    dispatch,
    locationKey,
    lostAfterMs,
    settleAfterMs,
  ]);

  // What the person does on the page: selecting the target, giving it a value. One choice is several events (the
  // label's click, the control's, its change): they end this step only.
  useEffect(() => {
    if (!guide || !step || state.status !== "running") return undefined;
    const type = step.advanceOn.type;
    if (type !== "click" && type !== "value") return undefined;
    const name = step.target;
    if (!name) return undefined;
    const at = guide.steps.indexOf(step);
    const onEvent = (event: Event) => {
      const element = findTarget(name);
      const from = event.target instanceof Element ? event.target : null;
      if (!element || !from || !element.contains(from)) return;
      if (step.advanceOn.type === "click" && event.type !== "click") return;
      if (
        step.advanceOn.type === "value" &&
        !valueHolds(step.advanceOn.valid, element, event)
      )
        return;
      window.setTimeout(() => dispatch({ type: "acted", guide, step: at }), 0);
    };
    const kinds =
      type === "click" ? ["click"] : ["click", "change", "focusout"];
    for (const kind of kinds) document.addEventListener(kind, onEvent, true);
    return () => {
      for (const kind of kinds)
        document.removeEventListener(kind, onEvent, true);
    };
  }, [guide, step, state.status, dispatch]);

  // ─── The card: its host, place, focus and keyboard ───────────────────────
  const paused = Boolean(running && foreign);
  const showing =
    state.status === "running" ||
    state.status === "away" ||
    state.status === "done";
  const host = useCardHost(showing, paused ? null : ownWindow);
  const sheetReserveRef = useRef(0);
  const floatReserveRef = useRef(0);
  const [cardSize, setCardSize] = useState<Size | null>(null);
  const [view, setView] = useState<Size>(() =>
    typeof window === "undefined" ? { width: 0, height: 0 } : viewport(),
  );
  const stepKey = running
    ? `${running.guide}:${running.step}:${state.status}${paused ? ":paused" : ""}`
    : state.status;
  const inWindow = Boolean(ownWindow) && !paused;

  // biome-ignore lint/correctness/useExhaustiveDependencies: measures again when a new card is drawn (step, phone, window).
  useLayoutEffect(() => {
    const element = card.current;
    if (!element) {
      setCardSize(null);
      return undefined;
    }
    const measure = () => {
      const size = { width: element.offsetWidth, height: element.offsetHeight };
      setCardSize((previous) =>
        previous &&
        previous.width === size.width &&
        previous.height === size.height
          ? previous
          : size,
      );
      setView((previous) =>
        previous.width === window.innerWidth &&
        previous.height === window.innerHeight
          ? previous
          : viewport(),
      );
    };
    measure();
    const resize =
      typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    resize?.observe(element);
    window.addEventListener("resize", measure, { passive: true });
    return () => {
      resize?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [stepKey, phone, inWindow]);

  // The target comes into view below the header when its step opens, and once more after the card took the focus.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per step; a pause or a new step reruns it, not every render.
  useEffect(() => {
    const element = (step?.target ? findTarget(step.target) : null) ?? target;
    if (!element || state.status !== "running" || paused) return undefined;
    const reserve = () => sheetReserveRef.current || floatReserveRef.current;
    const undo = [bringIntoView(element, reserve())];
    const again = window.setTimeout(() => {
      if (element.isConnected) undo.push(bringIntoView(element, reserve()));
    }, 300);
    return () => {
      window.clearTimeout(again);
      // Fixed chrome the step scrolled (the sidebar) goes back as it was, last move first.
      for (const back of undo.reverse()) back();
    };
  }, [target, stepKey, state.status]);

  // A polite live region says "Step n of total. Title" once per step, and that the guide is paused under a window.
  const [said, setSaid] = useState("");
  const announce = useCallback(() => {
    const now = stateRef.current;
    if (!liveGuideIsRunning(now)) return;
    const definition = live.current.guides[now.guide];
    const current = definition?.steps[now.step];
    if (!definition || !current) return;
    const words = live.current.text.step(now.guide, current);
    setSaid("");
    window.setTimeout(
      () =>
        setSaid(
          t("live.announce", {
            ...liveGuideStepCount(definition, now),
            title: words.title,
          }),
        ),
      30,
    );
  }, [t]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: says each step once; `stepKey` changes with the step and the pause.
  useEffect(() => {
    if (paused) {
      setSaid("");
      const timer = window.setTimeout(() => setSaid(t("live.paused")), 30);
      return () => window.clearTimeout(timer);
    }
    if (state.status === "running" || state.status === "away") announce();
    if (state.status === "idle" || state.status === "picking") setSaid("");
    return undefined;
  }, [stepKey]);

  // Decision 5: the card takes the focus only on a step the person does not do with the keyboard in its target.
  const takesFocus = step
    ? liveGuideTakesFocus(
        step,
        step.target ? liveGuideTargetKind(step.target) : undefined,
      )
    : true;

  useEffect(() => {
    if (!running && state.status !== "done") return undefined;
    const onKey = (event: KeyboardEvent) => {
      const element = card.current;
      if (!element) return;
      const focused = document.activeElement;
      const inCard = focused instanceof Node && element.contains(focused);
      if (event.key === "Escape") {
        // A dialog or popup of the page that has the focus: the page's, untouched. Otherwise the guide stops at once
        // (decision 6). The done card closes.
        if (state.status === "done") {
          if (!inCard) return;
          event.preventDefault();
          dispatch({ type: "close-done" });
          giveFocusBack(true);
          return;
        }
        const pageLayer =
          focused instanceof Element &&
          (focused.closest(OPEN_POPUP_SELECTOR) !== null ||
            (topWindow() !== null && !inCard));
        if (
          pageLayer ||
          (!inCard && focused instanceof Element && target?.contains(focused))
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        stopNow();
        return;
      }
      // F6 moves between the card and the step's control (decision 5, documented in guide-patterns.md).
      if (
        event.key === "F6" &&
        target &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey
      ) {
        const ofTarget = focusableIn(target);
        if (inCard && ofTarget.length > 0) {
          event.preventDefault();
          ofTarget[0]?.focus();
        } else if (
          !inCard &&
          focused instanceof Node &&
          target.contains(focused)
        ) {
          event.preventDefault();
          focusQuietly(element);
        }
        return;
      }
      if (event.key !== "Tab" || !target) return;
      const inside = focusableIn(element, { ofGuide: true });
      const ofTarget = focusableIn(target);
      if (ofTarget.length === 0) return;
      // From the card's last control into the target, and back from the target's first control.
      if (
        !event.shiftKey &&
        inCard &&
        (focused === inside[inside.length - 1] ||
          (focused === element && inside.length === 0))
      ) {
        event.preventDefault();
        ofTarget[0]?.focus();
      } else if (
        event.shiftKey &&
        focused === ofTarget[0] &&
        inside.length > 0
      ) {
        event.preventDefault();
        inside[inside.length - 1]?.focus();
      }
    };
    // Capture on `window`, before Radix's own Escape handler on the document.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [running, state.status, target, dispatch, giveFocusBack, stopNow]);

  // A press on a dim band does nothing on the page: the focus goes to the card and the step is said again.
  const onDim = useCallback(
    (event: { preventDefault: () => void; stopPropagation: () => void }) => {
      event.preventDefault();
      event.stopPropagation();
      focusQuietly(card.current);
      announce();
    },
    [announce],
  );

  // Decision 4: the card keeps its place; never moved under the pointer or while the person types in the target.
  const placeRef = useRef<{
    key: string;
    x: number;
    y: number;
    height?: number;
    lit?: Box | null;
  } | null>(null);
  const pointerOver = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: listens on the card drawn for this step.
  useEffect(() => {
    const element = card.current;
    if (!element) return undefined;
    const enter = () => {
      pointerOver.current = true;
    };
    const leave = () => {
      pointerOver.current = false;
    };
    element.addEventListener("pointerenter", enter);
    element.addEventListener("pointerleave", leave);
    return () => {
      element.removeEventListener("pointerenter", enter);
      element.removeEventListener("pointerleave", leave);
      pointerOver.current = false;
    };
  }, [stepKey, cardSize]);

  const dir = rtl ? "rtl" : "ltr";
  let layer: ReactNode = null;
  let cardNode: ReactNode = null;
  let placed = false;
  let sheetReserve = 0;
  let floatReserve = 0;
  let sheetDocked: { edge: "top" | "bottom"; size: number } | null = null;
  if (running && guide && step && !paused) {
    const words = text.step(running.guide, step);
    const awayCard = running.status === "away";
    // A target with no box yet (a sheet still sliding in) or wholly out of the viewport lights nothing: no ring at a
    // corner of the screen, no dim around an empty place.
    const seen = !awayCard && box ? cutoutBox(box, view) : null;
    const whole = seen && seen.width > 0 && seen.height > 0 ? seen : null;
    // A region too large for the card to stand beside keeps its top lit and leaves the bottom band to the card, on the
    // page and in a window alike (a dialog as wide as the content leaves no room beside a long list in it). On a phone
    // the docked sheet covers the bottom, so a tall target is lit down to a gap above it.
    const band =
      !whole || !cardSize
        ? 0
        : phone
          ? cardSize.height + CARD_GAP
          : cardSize.height + CARD_GAP + CARD_MARGIN;
    const cutout = whole
      ? fitCutout(
          whole,
          band,
          view,
          phone ? undefined : (cardSize ?? undefined),
          dir,
        )
      : null;
    const lit = cutout
      ? [cutout, ...(frame ? [frame] : []), ...(opened ? [opened] : [])]
      : [];
    // The dim rule (ticket 16): a step with a target on the page and outside any window dims the page around it; a
    // step without a target, the away card and a paused guide dim nothing; in a window its own backdrop is the dim.
    const dim = cutout && !frame && !inWindow ? dimAround(lit, view) : null;
    // The sheet docks away from the target and what it opened, never from the whole window it stands in: a dialog that
    // fills a phone would otherwise always send the sheet to the bottom, over the dialog's own Save.
    const mode: GuideCardMode =
      phone && !awayCard
        ? sheetDock(
            cutout ? unionBox([cutout, ...(opened ? [opened] : [])]) : null,
            view,
            cardSize?.height ?? 0,
          ) === "bottom"
          ? "sheet-bottom"
          : "sheet-top"
        : "floating";
    sheetReserve =
      mode === "sheet-bottom" ? Math.ceil(cardSize?.height ?? 0) : 0;
    // A floating card that cannot stand beside a wide target keeps a band free below it when the target is scrolled
    // into view (the counters of the tour at 1094 px were cut short where a small scroll fitted both).
    floatReserve =
      mode === "floating" && !awayCard && box && cardSize
        ? cardBand(box, cardSize, view, dir)
        : 0;
    if (mode !== "floating" && cardSize)
      sheetDocked = {
        edge: mode === "sheet-top" ? "top" : "bottom",
        size: Math.ceil(cardSize.height),
      };
    const kept = cutout && target ? keepClearOf(target) : null;
    const chrome = [...chromeBoxes(target), ...(toastAt ? [toastAt] : [])];
    // In a window the card may stand over the window (never over its header and close control, never over the target).
    const clear =
      cutout && kept
        ? {
            lit: [cutout, ...(opened ? [opened] : [])],
            row: kept.row,
            chrome,
            next: nextBox,
            primary: kept.primary,
            others: [...kept.others, ...(frame ? [frame] : [])],
          }
        : undefined;
    const placeKey = `${stepKey}:${dir}:${view.width}x${view.height}`;
    const previous = placeRef.current?.key.startsWith(`${stepKey}:`)
      ? placeRef.current
      : null;
    const typing = Boolean(
      target &&
        document.activeElement instanceof Node &&
        target.contains(document.activeElement),
    );
    // The hold keeps a place only as it was found for this card: a place found while the card still had the previous
    // step's size (its words not drawn yet) is placed again, even under the pointer, or the grown card covers the row.
    // The same for a place found against another box of the target (a render that still held the previous step's
    // control): the target moved, so the card is placed again.
    const sameCard = Boolean(
      previous &&
        cardSize &&
        Math.abs((previous.height ?? 0) - cardSize.height) < 1 &&
        sameBox(previous.lit ?? null, cutout),
    );
    const place =
      mode === "floating" && cardSize
        ? cutout && clear
          ? placeCardKept(
              previous && previous.key === placeKey ? previous : null,
              cutout,
              cardSize,
              view,
              dir,
              step.placement ?? "auto",
              clear,
              (pointerOver.current || typing) && sameCard,
            )
          : centreCard(cardSize, view)
        : null;
    if (place)
      placeRef.current = {
        key: placeKey,
        x: place.x,
        y: place.y,
        height: cardSize?.height ?? 0,
        lit: cutout,
      };
    placed = mode !== "floating" ? true : Boolean(place);
    const style =
      mode === "floating"
        ? place
          ? { left: place.x, top: place.y, right: "auto" }
          : { left: 0, top: 0, right: "auto" }
        : undefined;
    const centre = cardSize ? centreCard(cardSize, view) : null;
    const awayStyle = centre
      ? { left: centre.x, top: centre.y, right: "auto" }
      : { left: 0, top: 0, right: "auto" };
    const fixed = (part: Box) => ({
      left: part.x,
      top: part.y,
      width: part.width,
      height: part.height,
    });
    const openers = liveGuideOpenersOf(step);
    const shownAt = shownRef.current ? openers.indexOf(shownRef.current) : -1;
    const viaOpener = shownAt >= 0 && step.target !== shownRef.current;
    const openerLabel = viaOpener
      ? (text.opener?.(openers[shownAt] as LiveGuideTarget) ?? null)
      : null;
    const sentence = openerLabel
      ? `${t.markup("live.via", { ...GUIDE_MARKUP, opener: openerLabel })} ${words.text}`
      : words.text;
    layer = (
      <>
        {dim?.map((part) => (
          // A dim band is a pointer guard, not a control: the keyboard reaches the card itself.
          <div
            key={`${part.x}:${part.y}:${part.width}:${part.height}`}
            aria-hidden="true"
            data-guide-dim=""
            className="fixed bg-pk-overlay/50"
            style={fixed(part)}
            onPointerDown={onDim}
          />
        ))}
        {cutout && (
          <div
            data-guide-ring=""
            data-target={shownRef.current ?? step.target}
            className="pointer-events-none fixed rounded-pk ring-2 ring-pk-accent"
            style={fixed(cutout)}
          />
        )}
      </>
    );
    const away = running.away ?? "elsewhere";
    const awayAction = liveGuideAwayAction(guide, running);
    const missingPart = away === "missing" ? firstControl(words.text) : null;
    const screen =
      away === "elsewhere" ? (text.screen?.(step.route) ?? null) : null;
    const awaySentence =
      away === "loop"
        ? t("live.awayLoop")
        : away === "missing"
          ? missingPart
            ? t.markup("live.awayMissingPart", {
                ...GUIDE_MARKUP,
                part: missingPart,
              })
            : t("live.awayMissing")
          : screen
            ? t("live.awayScreen", { screen })
            : t("live.awayText");
    cardNode = awayCard ? (
      <GuideAwayCard
        ref={card}
        {...liveGuideStepCount(guide, running)}
        title={words.title}
        sentence={awaySentence}
        away={away}
        action={awayAction}
        onBackToStep={(at) => dispatch({ type: "go-back", guide, step: at })}
        onGo={(to) => live.current.navigate(to)}
        onStop={stopNow}
        style={awayStyle}
        placed={Boolean(cardSize)}
        dir={dir}
      />
    ) : (
      <GuideStepCard
        ref={card}
        stepId={step.id}
        {...liveGuideStepCount(guide, running)}
        title={words.title}
        text={sentence}
        commit={step.commit === true}
        buttons={liveGuideButtonsOf(guide, running)}
        alreadyDone={running.startedPast ?? 0}
        onReviewPast={() => dispatch({ type: "review-past", guide })}
        fullGuideHref={fullGuideHref(running.guide)}
        onNext={() => dispatch({ type: "next", guide })}
        onDo={() => dispatch({ type: "do", guide })}
        doDisabled={doWaits}
        onBack={() =>
          dispatch({
            type: "back",
            guide,
            observation: observe(
              live.current.location,
              guide,
              running.step - 1,
            ),
          })
        }
        onSkip={() => dispatch({ type: "skip", guide })}
        onLater={() => dispatch({ type: "later", guide })}
        onStop={stopNow}
        style={style}
        mode={mode}
        placed={placed}
        dir={dir}
      />
    );
  } else if (state.status === "done") {
    const finished = guides[state.guide];
    const nextId =
      finished && !state.paused
        ? nextGuideAfter(
            state.guide,
            guides,
            completed ?? [],
            (id) => guideTopicById(id, { targetedPrep: true })?.group,
          )
        : null;
    const pausedEnd = state.paused;
    placed = true;
    cardNode = (
      <GuideDoneCard
        ref={card}
        title={text.title(state.guide)}
        result={text.result(state.guide)}
        paused={
          pausedEnd
            ? {
                done: pausedEnd.done,
                total: pausedEnd.total,
                at: pausedEnd.at,
                wrote: pausedEnd.wrote,
              }
            : null
        }
        onContinue={
          pausedEnd
            ? () =>
                api.startGuide(state.guide, {
                  source: "resume",
                  fromStep: pausedEnd.at,
                })
            : undefined
        }
        next={
          nextId
            ? {
                title: text.title(nextId),
                onStart: () => api.startGuide(nextId, { source: "next" }),
              }
            : null
        }
        onClose={() => {
          dispatch({ type: "close-done" });
          giveFocusBack(true);
        }}
        dir={dir}
      />
    );
  }

  // A phone's card docked at the bottom publishes its height: the page and phone dialogs end above it.
  useLayoutEffect(() => {
    sheetReserveRef.current = sheetReserve;
    floatReserveRef.current = floatReserve;
    const root = document.documentElement;
    if (sheetReserve > 0)
      root.style.setProperty(GUIDE_SHEET_HEIGHT_PROPERTY, `${sheetReserve}px`);
    else root.style.removeProperty(GUIDE_SHEET_HEIGHT_PROPERTY);
  }, [sheetReserve, floatReserve]);
  const dockEdge = sheetDocked?.edge ?? null;
  const dockSize = sheetDocked?.size ?? 0;
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (dockEdge) {
      root.setAttribute(GUIDE_SHEET_DOCK_ATTRIBUTE, dockEdge);
      root.style.setProperty(GUIDE_SHEET_SIZE_PROPERTY, `${dockSize}px`);
    } else {
      root.removeAttribute(GUIDE_SHEET_DOCK_ATTRIBUTE);
      root.style.removeProperty(GUIDE_SHEET_SIZE_PROPERTY);
    }
  }, [dockEdge, dockSize]);
  useEffect(
    () => () => {
      const root = document.documentElement;
      root.style.removeProperty(GUIDE_SHEET_HEIGHT_PROPERTY);
      root.removeAttribute(GUIDE_SHEET_DOCK_ATTRIBUTE);
      root.style.removeProperty(GUIDE_SHEET_SIZE_PROPERTY);
    },
    [],
  );

  // The focus goes to the card once it is placed, once per step, unless the step is done with the keyboard in its
  // target or the focus is already there (decision 5); a move of the focus no key or press caused within
  // `LIVE_GUIDE_FOCUS_RECLAIM_MS` (a dialog focusing itself when it opens) is taken back, never out of a field.
  const focusedKey = useRef<string | null>(null);
  // The control a keyboard step put the focus in, to follow the step's control when it moves to another element.
  const focusedInto = useRef<HTMLElement | null>(null);
  const stopReclaim = useRef<(() => void) | null>(null);
  // Inside the reclaim window: focus that fell to the page body (the card or the page under it mounted again while
  // the page loaded) comes back to the card. Falling to the body fires no `focusin`, so every render checks.
  const reclaimOpen = useRef(false);
  useEffect(() => () => stopReclaim.current?.(), []);
  // When the person last pressed or typed on the page (not on the card): a step that begins right after that (the
  // person opened the next control's list at once) leaves the focus where the person put it.
  const personActedAt = useRef(0);
  useEffect(() => {
    const note = (event: Event) => {
      if (isGuideEvent(event)) return;
      const at = event.target;
      if (at instanceof Element && at.closest(GUIDE_LAYER_SELECTOR)) return;
      personActedAt.current = performance.now();
    };
    document.addEventListener("pointerdown", note, true);
    document.addEventListener("keydown", note, true);
    return () => {
      document.removeEventListener("pointerdown", note, true);
      document.removeEventListener("keydown", note, true);
    };
  }, []);
  useEffect(() => {
    if (state.status === "idle" || state.status === "picking" || paused) {
      focusedKey.current = null;
      stopReclaim.current?.();
      return;
    }
    if (!placed) return;
    const element = card.current;
    if (!element) return;
    const inField = (node: Element | null) =>
      node instanceof Element &&
      node.matches(
        'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, select, [contenteditable="true"], [role="combobox"], [role="listbox"], [role="option"]',
      );
    if (focusedKey.current === stepKey) {
      const active = document.activeElement;
      if (
        reclaimOpen.current &&
        takesFocus &&
        (!active || active === document.body)
      )
        focusQuietly(element);
      // The step's control moved while the focus still stands where the step put it (the list's guide row became
      // the first row the guide can work on): the focus follows it, never left on another row's check box.
      const was = focusedInto.current;
      const now = step?.target ? findTarget(step.target) : null;
      if (was && active === was && now && !now.contains(was)) {
        const into = focusableIn(now)[0];
        if (into) {
          focusQuietly(into);
          focusedInto.current = into;
        }
      }
      return;
    }
    focusedInto.current = null;
    // The step's own control, read now: for a render after the step changed the `target` state can still hold the
    // previous step's element, and deciding against it kept the focus on the previous control (a switch, a row's
    // check box) or moved it there. Until the step's control or what lights it stands, nothing is decided.
    // A control in a closed menu: the opener on the page that leads to it is the step's way in (the card's sentence
    // names it), so the step never waits on the previous step's element for a control the menu has not drawn yet.
    const own = step?.target
      ? (findTarget(step.target) ??
        liveGuideOpenersOf(step)
          .map((opener) => findTarget(opener))
          .find(Boolean) ??
        null)
      : null;
    const before =
      running && guide && running.step > 0
        ? guide.steps[running.step - 1]?.target
        : undefined;
    if (
      !own &&
      target &&
      before &&
      before !== step?.target &&
      target.getAttribute("data-guide") === before
    )
      return;
    const here = own ?? target;
    // A keyboard step whose control is not on the page yet (the list still loading after the deep link): nothing to
    // focus yet; decided once it stands. A step that is away has the away card, which takes the focus below.
    if (state.status === "running" && !takesFocus && !here) return;
    focusedKey.current = stepKey;
    stopReclaim.current?.();
    const justActed =
      performance.now() - personActedAt.current <
      LIVE_GUIDE_FOCUS_RECLAIM_MS / 2;
    const heldByPerson = document.activeElement;
    // The control whose press ended the previous step (its switch) gives the focus to the card as before.
    const previousControl = before
      ? heldByPerson instanceof Element &&
        heldByPerson.closest(liveGuideSelector(before))
      : null;
    // Only a list, menu or pop-over the person just opened (or a field they are in): a focus a closing or opening
    // window moved (Radix's restore after the person's own Save) is still the card's.
    const inOpened =
      heldByPerson instanceof Element &&
      (inField(heldByPerson) ||
        Boolean(
          heldByPerson.closest(
            '[data-radix-popper-content-wrapper], [role="listbox"], [role="menu"]',
          ),
        ));
    if (
      justActed &&
      !previousControl &&
      inOpened &&
      heldByPerson instanceof HTMLElement &&
      !element.contains(heldByPerson)
    ) {
      focusedInto.current = null;
      return;
    }
    const focused = document.activeElement;
    const inTarget = Boolean(
      here && focused instanceof Node && here.contains(focused),
    );
    const keyboardStep = state.status === "running" && !takesFocus;
    // Where the focus belongs for this step: the card, or the step's own control on a keyboard step.
    let home: HTMLElement = element;
    if (keyboardStep || inTarget) {
      // The focus stays where the person works; the live region said the step (decision 5).
      const into =
        keyboardStep && !inTarget && here ? focusableIn(here)[0] : undefined;
      if (!into || (focused instanceof Element && inField(focused))) return;
      focusQuietly(into);
      focusedInto.current = into;
      // A window of the step before that closes now gives the focus back to its trigger or the page (Radix's
      // restore): taken back to the step's control, as for the card below.
      home = into;
    } else if (!(focused instanceof Node && element.contains(focused)))
      focusQuietly(element);
    let acted = false;
    reclaimOpen.current = true;
    const act = (event: Event) => {
      if (isGuideEvent(event)) return;
      acted = true;
      reclaimOpen.current = false;
    };
    // A keyboard step's control that moved since (see above) is the home from then on.
    const homeNow = () =>
      home !== element && focusedInto.current?.isConnected
        ? focusedInto.current
        : home;
    const reclaim = (event: FocusEvent) => {
      const to = event.target;
      const home = homeNow();
      if (
        acted ||
        !(to instanceof Node) ||
        element.contains(to) ||
        home.contains(to) ||
        !home.isConnected
      )
        return;
      if (to instanceof Element && inField(to)) return;
      focusQuietly(home);
    };
    // Checked once per frame as well: focus that dropped to the body (the element holding it was removed, which
    // fires no focus event), that another focus scope held (the closing picker) or that never reached the card (it
    // was not yet shown) comes back to the card until the person presses or types. Never out of a field.
    let frameId = 0;
    const watch = () => {
      frameId = 0;
      if (acted || !reclaimOpen.current) return;
      const active = document.activeElement;
      const now = home === element ? card.current : homeNow();
      if (
        now?.isConnected &&
        !(
          active instanceof Node &&
          (now.contains(active) || Boolean(card.current?.contains(active)))
        ) &&
        !inField(active)
      )
        focusQuietly(now);
      frameId = window.requestAnimationFrame(watch);
    };
    frameId = window.requestAnimationFrame(watch);
    // After the reclaim window, until the person presses or types: focus that drops to the page body (the card's
    // button disabled or removed, the card mounted again by a slow page) is nobody's, and fires no event; it goes
    // back to its home. Focus anywhere else is never taken (every-guide walk, a loaded host).
    let bodyTimer = 0;
    const toBody = () => {
      if (acted || document.hidden) return;
      const active = document.activeElement;
      // Dropped focus: the body, or a window's own container (Radix's focus scope takes it there when the element
      // holding it is removed, as after Acknowledge in the incident sheet).
      const dropped =
        !active ||
        active === document.body ||
        active.matches('[role="dialog"], [role="alertdialog"]');
      if (!dropped) return;
      const now = home === element ? card.current : homeNow();
      if (now?.isConnected) focusQuietly(now);
    };
    const lapse = () => {
      reclaimOpen.current = false;
      if (frameId) {
        window.cancelAnimationFrame(frameId);
        frameId = 0;
      }
      document.removeEventListener("focusin", reclaim, true);
      bodyTimer = window.setInterval(() => {
        if (acted) stop();
        else toBody();
      }, 250);
    };
    const stop = () => {
      reclaimOpen.current = false;
      window.clearTimeout(timer);
      window.clearInterval(bodyTimer);
      if (frameId) window.cancelAnimationFrame(frameId);
      document.removeEventListener("focusin", reclaim, true);
      document.removeEventListener("keydown", act, true);
      document.removeEventListener("pointerdown", act, true);
      if (stopReclaim.current === stop) stopReclaim.current = null;
    };
    document.addEventListener("focusin", reclaim, true);
    document.addEventListener("keydown", act, true);
    document.addEventListener("pointerdown", act, true);
    const timer = window.setTimeout(lapse, LIVE_GUIDE_FOCUS_RECLAIM_MS);
    stopReclaim.current = stop;
  });

  return (
    <Context.Provider value={api}>
      {children}
      {state.status === "picking" && picker ? picker(api) : null}
      {layer && typeof document !== "undefined"
        ? createPortal(
            <div
              data-guide-layer=""
              aria-hidden="true"
              className="pointer-events-none fixed inset-0"
              data-status={state.status}
            >
              {layer}
            </div>,
            document.body,
          )
        : null}
      {cardNode && host ? createPortal(cardNode, host) : null}
      {stopped && state.status === "idle" && typeof document !== "undefined"
        ? createPortal(
            <div data-guide-layer="" data-guide-stopped="">
              <GuideStoppedNote
                title={text.title(stopped.guide)}
                at={guides[stopped.guide] ? stopped.at : null}
                onContinue={() => {
                  const { guide: id, at } = stopped;
                  setStopped(null);
                  api.startGuide(id, { source: "resume", fromStep: at });
                }}
                onClose={() => {
                  setStopped(null);
                  focusLauncher();
                }}
                dir={dir}
              />
            </div>,
            document.body,
          )
        : null}
      {showing && host
        ? createPortal(
            <div
              role="status"
              aria-live="polite"
              className="sr-only"
              data-guide-live
            >
              {said}
            </div>,
            host,
          )
        : null}
    </Context.Provider>
  );
}
