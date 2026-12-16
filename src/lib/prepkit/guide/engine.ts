// Prompt 71 P7.2, ported from Pulsy `lib/guide/engine.ts`. The live guide's engine as a pure module: every transition of a running guide, with no DOM, no clock and no word.
// The runtime feeds it what the page shows (`LiveGuideObservation`) and what the person does; the DOM layer only finds
// targets and draws.
//
// - "Next" moves one step forward, "Back" one step back, and only the page itself (the person's own navigation, a
//   dialog opening or closing, what ends a step becoming true) moves the guide otherwise: one step at a time, except
//   the person's own change of screen to an earlier step's screen.
// - A step whose screen is not the current one is shown as the away card with its own number; the guide never falls
//   back to a step that stands everywhere (a navigation item).
// - A dialog over the page is part of the current screen.
// - A commit step ends only on proof of success; "I'll do it later" ends the guide without anything on the page.
import type { GuideStartSource, LiveGuideId } from "./ids";
import {
  type GuideLocation,
  guideAddressIsSafe,
  guideAddressOf,
  guideRouteIsAddress,
  guideRouteMatches,
} from "./location";
import { liveGuideNextDoes, liveGuideStepButtons } from "./rules";
import type { LiveGuideTarget } from "./targets";
import type {
  LiveGuide,
  LiveGuideButtons,
  LiveGuideSignal,
  LiveGuideStep,
} from "./types";

/** An index the surrounding code already bounds: a miss is a bug, never a guide state. */
function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("guide: index out of range");
  return value;
}

/** What the page shows now. */
export interface LiveGuideObservation {
  /** The path and, only, the `panel` and `tab` of the current location (decision 6). */
  location: GuideLocation;
  /** The targets on the page and visible. */
  present: ReadonlySet<LiveGuideTarget>;
  /**
   * `false` while the page may still bring the current step's target (it is arriving, or the target went missing a
   * moment ago): the guide then never leaves its step for a missing target. Left out, the page is taken as settled.
   */
  settled?: boolean;
  /** The targets on the page behind a modal dialog or sheet open over it: not another screen. */
  covered?: ReadonlySet<LiveGuideTarget>;
  /** The targets present inside the dialog or sheet open over the page. */
  inWindow?: ReadonlySet<LiveGuideTarget>;
  /** The targets whose value holds now (a field with text, a choice made); read for the running step and the one before. */
  holding?: ReadonlySet<LiveGuideTarget>;
}

/**
 * Why a running step is not shown with its cutout: its screen is another (`elsewhere`), its part did not come
 * (`missing`), or the guide went back and forth between the same two screens a second time without anything done
 * (`loop`, the loop guard: it stops alternating until the person chooses).
 */
export type LiveGuideAway = "elsewhere" | "missing" | "loop";

export interface LiveGuideRun {
  /** `away`: the step is not on this screen (`elsewhere`) or its part did not come (`missing`): the away card. */
  status: "running" | "away";
  guide: LiveGuideId;
  /** The step's place in the guide, from 0. */
  step: number;
  source: GuideStartSource;
  /** The person came back to this step ("Back"), or resumed it: it is kept until the person moves. */
  held: boolean;
  /** The step was resumed ("Continue from step N", a reload). */
  resumed?: boolean;
  /** The steps seen, so each is counted once. */
  seen: readonly number[];
  /** What ends the step was true at the last look. */
  endTrue?: boolean;
  /** The step's value held at the last look. */
  valueHolds?: boolean;
  /** While held: whether what ends the step was true at the last look; `null` before the first. */
  holdEnd?: boolean | null;
  /** Per step, the last address of this run where it stood: "Take me there" for a route with a parameter. */
  addresses?: Readonly<Record<number, string>>;
  /** Steps this account's page passes (`passWhenAbsent` with the part not there): the count leaves them out (QA G2). */
  absent?: readonly number[];
  /** Steps 1 to this number were already done when the run started; 0 once the guide moved. */
  startedPast?: number;
  /** Why the step is not shown (`status: 'away'`). */
  away?: LiveGuideAway;
  /** The step's target is behind a dialog open over the page: the card stands without a cutout. */
  covered?: boolean;
  /**
   * The step's target was seen inside a dialog: when that dialog closes without the step's end, the guide goes back to
   * the step that opened it.
   */
  inWindow?: boolean;
  /**
   * The step was reached by a signal (the person's write succeeded) and has not stood yet: the page may still be
   * moving to its screen, so it never falls back to an earlier step; it waits.
   */
  afterSignal?: boolean;
  /** The steps passed undone in this run ("Skip this step", "I'll do it later", or a step that needed one of them). */
  skipped?: readonly number[];
  /** A commit step of this run was done (its write's signal came): the paused end never says "nothing was saved". */
  wrote?: boolean;
  /** The last steps shown, newest last, for the loop guard (ticket 5): reset by every move the person makes. */
  trail?: readonly string[];
  /** For a `nextWhen: "next-stands"` step: whether the following step stands now ("Next" is offered only then). */
  nextReady?: boolean;
  /** No later step can stand on this screen: the step is the last reachable one here (Finish rather than Skip). */
  lastHere?: boolean;
}

export type LiveGuideState =
  | { status: "idle" }
  /** The list of guides is open. */
  | { status: "picking" }
  | LiveGuideRun
  /**
   * The guide is over. `paused`: it ended on "Skip this step" or "I'll do it later" with no step left that does not
   * need a skipped one (decision 7): never done, never recorded as completed; it continues from step `at` (from 0).
   */
  | { status: "done"; guide: LiveGuideId; paused?: LiveGuidePaused };

/** A paused end: where it continues, how many steps of the guide are done, and whether a write of the run succeeded. */
export interface LiveGuidePaused {
  at: number;
  done: number;
  total: number;
  wrote: boolean;
}

export type LiveGuideEvent =
  | { type: "open-picker" }
  | { type: "close-picker" }
  | {
      type: "start";
      guide: LiveGuide;
      source: GuideStartSource;
      fromStep?: number;
      observation?: LiveGuideObservation;
      /** A resumed run's remembered addresses. */
      addresses?: Readonly<Record<number, string>>;
    }
  /** The page changed: a route, a target added or removed. */
  | { type: "observe"; guide: LiveGuide; observation: LiveGuideObservation }
  /** The person acted on the target of step `step` (its index): one act of several events ends one step only. */
  | { type: "acted"; guide: LiveGuide; step?: number }
  /** A page said a write succeeded (`guideDid`). */
  | { type: "signal"; guide: LiveGuide; signal: LiveGuideSignal }
  /** "Next" / "Finish": nothing happens on the page. */
  | { type: "next"; guide: LiveGuide }
  /** "Do it for me": the guide does a `nav`, `tab` or `open` step, or goes to a route without a parameter. */
  | { type: "do"; guide: LiveGuide }
  /** "Skip this step": the guide goes on to the next step that needs no skipped one, or ends paused. */
  | { type: "skip"; guide: LiveGuide }
  /** "I'll do it later" on a commit step: like Skip; nothing on the page is touched. */
  | { type: "later"; guide: LiveGuide }
  /** "Show me those steps": the steps the page already showed done are shown from the first, held. */
  | { type: "review-past"; guide: LiveGuide }
  | { type: "back"; guide: LiveGuide; observation?: LiveGuideObservation }
  /** The away card's "Back to step {m}": the guide goes to that step, kept, and to its address. */
  | { type: "go-back"; guide: LiveGuide; step: number }
  /** The target has been missing for `LIVE_GUIDE_LOST_AFTER_MS` on its own screen. */
  | { type: "lost" }
  | { type: "stop" }
  | { type: "close-done" };

/** What a transition asks of the layers around the reducer; the reducer does none of it. */
export type LiveGuideEffect =
  | { type: "started"; guide: LiveGuideId; source: GuideStartSource }
  | { type: "step-viewed"; guide: LiveGuideId; step: number }
  | {
      type: "step-completed";
      guide: LiveGuideId;
      step: number;
      by: "action" | "next" | "later" | "skip";
    }
  | { type: "target-lost"; guide: LiveGuideId; step: number }
  /** `step` is the step it continues from (from 1); `paused`: the paused end (decision 7), not a stop the person asked for. */
  | { type: "stopped"; guide: LiveGuideId; step: number; paused?: true }
  | { type: "completed"; guide: LiveGuideId }
  /** "Do it for me": only ever a `nav`, `tab` or `open` target, or a route without a parameter. */
  | { type: "do"; action: "click-target"; target: LiveGuideTarget }
  | { type: "do"; action: "navigate"; to: string }
  /** Go to an address of the dashboard (the away card's "Back to step {m}"): it writes nothing. */
  | { type: "go"; to: string };

export interface LiveGuideTransition {
  state: LiveGuideState;
  effects: LiveGuideEffect[];
}

export const LIVE_GUIDE_IDLE: LiveGuideState = { status: "idle" };

/** Whether a state is a running guide (its card, or its away card). */
export function liveGuideIsRunning(
  state: LiveGuideState,
): state is LiveGuideRun {
  return state.status === "running" || state.status === "away";
}

function routeOk(
  step: LiveGuideStep,
  observation: LiveGuideObservation,
): boolean {
  return (
    step.route === undefined ||
    guideRouteMatches(step.route, observation.location)
  );
}

/**
 * What opens a step's target: its `opener`, when it has one. PrepKit's shell has no menu a guide must open first (a
 * step on another page shows the away card and "Take me there" instead).
 */
export function liveGuideOpenersOf(step: LiveGuideStep): LiveGuideTarget[] {
  return step.opener ? [step.opener] : [];
}

/** The target a step shows on this page: its own when it is there, else the nearest opener that is there; `null` when none is. */
export function liveGuideShownTarget(
  step: LiveGuideStep,
  observation: LiveGuideObservation,
): LiveGuideTarget | null {
  if (step.target === undefined) return null;
  if (observation.present.has(step.target)) return step.target;
  return (
    liveGuideOpenersOf(step).find((opener) =>
      observation.present.has(opener),
    ) ?? null
  );
}

/** Whether a step can stand on this page: its route is the page's and its target, or what opens it, is there. */
export function liveGuideStepStands(
  step: LiveGuideStep,
  observation: LiveGuideObservation,
): boolean {
  return (
    routeOk(step, observation) &&
    (step.target === undefined ||
      liveGuideShownTarget(step, observation) !== null)
  );
}

/**
 * Whether what ends a step is true on this page (the route is reached, the awaited target is there, behind a dialog
 * too for a step that is not itself in that dialog). A click, a value, "Next" and a signal are acts, never a state.
 */
export function liveGuideStepAlreadyDone(
  step: LiveGuideStep,
  observation: LiveGuideObservation,
): boolean {
  if (step.doneWhen !== undefined && observation.present.has(step.doneWhen))
    return true;
  if (step.advanceOn.type === "route")
    return guideRouteMatches(step.advanceOn.match, observation.location);
  if (step.advanceOn.type === "appear") {
    if (observation.present.has(step.advanceOn.target)) return true;
    const inItsWindow =
      step.target !== undefined &&
      Boolean(observation.inWindow?.has(step.target));
    return (
      !inItsWindow && Boolean(observation.covered?.has(step.advanceOn.target))
    );
  }
  return false;
}

/**
 * Whether a step's part is on its page but behind a window (a dialog, a sheet): its control, or — when neither the
 * control nor any of its openers shows — an opener (a menu button behind the phone's Filters sheet).
 */
export function liveGuideStepCovered(
  step: LiveGuideStep,
  observation: LiveGuideObservation,
): boolean {
  if (step.target === undefined || observation.present.has(step.target))
    return false;
  if (observation.covered?.has(step.target)) return true;
  const openers = liveGuideOpenersOf(step);
  if (openers.some((opener) => observation.present.has(opener))) return false;
  return openers.some((opener) => Boolean(observation.covered?.has(opener)));
}

const targetCovered = liveGuideStepCovered;

export type LiveGuideResolution =
  /** The step stays: shown, behind a dialog (`covered`), or waiting for its part (`wait`: the lost clock runs). */
  | { kind: "stay"; covered?: boolean; wait?: boolean }
  /** The page moved the guide to another step. */
  | { kind: "move"; step: number }
  /** The step is on another screen: the away card. */
  | { kind: "away" }
  /** What ended the last step is true: the guide is over. */
  | { kind: "done" };

interface Standing {
  step: number;
  held: boolean;
  resumed?: boolean;
  holdEnd?: boolean | null;
  inWindow?: boolean;
  afterSignal?: boolean;
}

/**
 * The step to stand on after a change of the page, in this order:
 * 1. What ends the step is true: one step forward, unless the person came back to it and it was already true then.
 * 2. A text the step before asked for was emptied: back to it.
 * 3. The step stands: it stays.
 * 4. Its target is behind a dialog: the dialog is this screen; one step forward when the next stands in it, else stay.
 * 5. Its screen is another: the nearest earlier step whose screen this is, else away.
 * 6. On its screen with its part missing on a page at rest: a step of a dialog that closed goes back to the step that
 *    opened it; an optional step is passed when the next stands; else it waits and the lost clock says so.
 */
export function resolveLiveGuideStep(
  guide: LiveGuide,
  at: Standing,
  observation: LiveGuideObservation,
): LiveGuideResolution {
  const steps = guide.steps;
  const index = Math.min(Math.max(at.step, 0), steps.length - 1);
  const step = must(steps[index]);
  const last = index === steps.length - 1;
  const settled = observation.settled !== false;
  const forward = (): LiveGuideResolution =>
    last ? { kind: "done" } : { kind: "move", step: index + 1 };

  if (liveGuideStepAlreadyDone(step, observation)) {
    // A resumed step whose end is true and that cannot stand here (the person reached the page it leads to, then
    // reloaded) is done: it never holds the guide on a screen it cannot show (ticket 3 of 2026-12-09).
    const release =
      !at.held ||
      at.holdEnd === false ||
      (at.resumed === true &&
        (targetCovered(step, observation) ||
          !liveGuideStepStands(step, observation)));
    if (release) return forward();
  }

  const before = index > 0 ? must(steps[index - 1]) : null;
  if (
    before &&
    before.advanceOn.type === "value" &&
    before.advanceOn.valid === "filled" &&
    !before.optional &&
    before.target &&
    observation.holding &&
    observation.present.has(before.target) &&
    routeOk(before, observation) &&
    !observation.holding.has(before.target)
  ) {
    return { kind: "move", step: index - 1 };
  }

  // Resumed (a reload, "Continue from step {n}"): a step whose needed text is gone goes back to the step that types
  // it (ticket 12 of 2026-12-09).
  if (at.resumed === true && settled) {
    const gone = liveGuideNeededValueGone(guide, index, observation);
    if (gone >= 0) return { kind: "move", step: gone };
  }
  if (liveGuideStepStands(step, observation)) return { kind: "stay" };
  if (at.afterSignal === true && !targetCovered(step, observation))
    return { kind: "stay", wait: true };
  // Resumed on a page where the step cannot stand (its dialog is closed): the nearest earlier step that stands, so
  // "Do it for me" or the person reopens what it needs. Never a step that cannot stand.
  if (at.resumed === true && settled && !targetCovered(step, observation)) {
    for (let other = index - 1; other >= 0; other -= 1)
      if (liveGuideStepStands(must(steps[other]), observation))
        return { kind: "move", step: other };
  }

  if (targetCovered(step, observation) && routeOk(step, observation)) {
    const next = last ? null : must(steps[index + 1]);
    if (
      (!at.held || at.resumed) &&
      settled &&
      next?.target &&
      observation.inWindow?.has(next.target) &&
      liveGuideStepStands(next, observation)
    ) {
      return { kind: "move", step: index + 1 };
    }
    return { kind: "stay", covered: true };
  }

  const ownScreen = (other: LiveGuideStep) =>
    other.route !== undefined &&
    routeOk(other, observation) &&
    liveGuideStepStands(other, observation);
  const nearestEarlier = () => {
    for (let other = index - 1; other >= 0; other -= 1)
      if (ownScreen(must(steps[other]))) return other;
    return -1;
  };
  // The step's page with a panel over it (the Notifications sheet still open after its own save): the control stands
  // behind that window. It is covered, never another screen: going back to the panel's steps looped (the walk's R2).
  if (
    step.route !== undefined &&
    !routeOk(step, observation) &&
    observation.location.panel &&
    guideRouteMatches(step.route, { ...observation.location, panel: null }) &&
    targetCovered(step, observation)
  ) {
    return { kind: "stay", covered: true };
  }
  if (step.route !== undefined && !routeOk(step, observation)) {
    const earlier = nearestEarlier();
    if (earlier >= 0) return { kind: "move", step: earlier };
    return settled ? { kind: "away" } : { kind: "stay", wait: true };
  }

  if (!settled) return { kind: "stay", wait: true };
  const windowOpen = (observation.inWindow?.size ?? 0) > 0;
  // This step stood in a dialog the step before opened, and that dialog closed without this step's end (Cancel, the
  // close button, Escape, a press outside): back to the step that opens it.
  if (
    before &&
    at.inWindow === true &&
    !windowOpen &&
    before.advanceOn.type === "appear" &&
    !observation.present.has(before.advanceOn.target) &&
    !observation.covered?.has(before.advanceOn.target) &&
    liveGuideStepStands(before, observation)
  ) {
    return { kind: "move", step: index - 1 };
  }
  if (
    !at.held &&
    step.optional &&
    !last &&
    liveGuideStepStands(must(steps[index + 1]), observation)
  )
    return { kind: "move", step: index + 1 };
  if (step.route === undefined && !windowOpen) {
    const earlier = nearestEarlier();
    if (earlier >= 0) return { kind: "move", step: earlier };
    if (steps.slice(0, index).some((other) => other.route !== undefined))
      return { kind: "away" };
  }
  return { kind: "stay", wait: true };
}

/**
 * The earliest step a step needs (directly or through another) that types a text which is no longer on the page: its
 * field is there and empty. -1 when none.
 */
export function liveGuideNeededValueGone(
  guide: LiveGuide,
  index: number,
  observation: LiveGuideObservation,
): number {
  const needed = new Set<number>();
  const walk = (at: number) => {
    for (const id of must(guide.steps[at]).needs ?? []) {
      const other = guide.steps.findIndex((step) => step.id === id);
      if (other >= 0 && !needed.has(other)) {
        needed.add(other);
        walk(other);
      }
    }
  };
  walk(index);
  for (const other of [...needed].sort((a, b) => a - b)) {
    const step = must(guide.steps[other]);
    if (
      step.advanceOn.type !== "value" ||
      step.target === undefined ||
      !observation.holding
    )
      continue;
    if (
      observation.present.has(step.target) &&
      routeOk(step, observation) &&
      !observation.holding.has(step.target)
    )
      return other;
  }
  return -1;
}

/**
 * The step a guide starts on: the first step, then on past every step whose end the page already shows (the card says
 * which were already done, and offers to show them). `held` when the last step's end is already true.
 */
export function liveGuideStartStep(
  guide: LiveGuide,
  observation: LiveGuideObservation,
): { step: number; held: boolean } {
  // Only steps whose end the page shows are passed: a step whose route is this page is never a reason to pass the
  // steps before it (ticket 14 of 2026-12-09: "4 steps were already done" over the steps the guide is about).
  let at = 0;
  while (
    at < guide.steps.length - 1 &&
    liveGuideStepAlreadyDone(must(guide.steps[at]), observation)
  )
    at += 1;
  const held =
    at === guide.steps.length - 1 &&
    liveGuideStepAlreadyDone(must(guide.steps[at]), observation);
  return { step: at, held };
}

function view(
  state: LiveGuideRun,
  step: number,
  held: boolean,
  effects: LiveGuideEffect[],
): LiveGuideRun {
  const seen = state.seen.includes(step) ? state.seen : [...state.seen, step];
  if (seen !== state.seen)
    effects.push({ type: "step-viewed", guide: state.guide, step: step + 1 });
  return {
    ...state,
    status: "running",
    step,
    held,
    seen,
    resumed: false,
    holdEnd: null,
    endTrue: false,
    valueHolds: false,
    startedPast: 0,
    away: undefined,
    covered: false,
    inWindow: false,
    afterSignal: false,
    nextReady: undefined,
    lastHere: undefined,
  };
}

/** The steps passed in this run that were not done: their indexes, ascending. */
function skippedOf(state: LiveGuideRun): number[] {
  return [...(state.skipped ?? [])].sort((a, b) => a - b);
}

/** Whether a step needs one of the given steps (by index). */
function needsOneOf(
  guide: LiveGuide,
  index: number,
  skipped: ReadonlySet<number>,
): boolean {
  return (must(guide.steps[index]).needs ?? []).some((id) =>
    skipped.has(guide.steps.findIndex((other) => other.id === id)),
  );
}

/**
 * The paused end (decision 7): the guide is over but not done. It continues from the first step passed undone; it is
 * reported as stopped there, never as completed.
 */
function pausedEnd(
  state: LiveGuideRun,
  guide: LiveGuide,
  skipped: readonly number[],
  effects: LiveGuideEffect[],
): LiveGuideState {
  const at = Math.min(...skipped);
  effects.push({
    type: "stopped",
    guide: state.guide,
    step: at + 1,
    paused: true,
  });
  const total = guide.steps.length;
  return {
    status: "done",
    guide: state.guide,
    paused: {
      at,
      done: total - skipped.length,
      total,
      wrote: state.wrote === true,
    },
  };
}

/**
 * "Skip this step" and "I'll do it later": on to the next step that needs none of the steps passed undone, passing
 * every step that does; the paused end when none is left. An optional step skipped is not left undone (it is a
 * choice the guide offers, like a test). Nothing on the page is asked for.
 */
function passOn(
  state: LiveGuideRun,
  guide: LiveGuide,
  by: "skip" | "later",
  effects: LiveGuideEffect[],
): LiveGuideState {
  effects.push({
    type: "step-completed",
    guide: state.guide,
    step: state.step + 1,
    by,
  });
  const skipped = new Set(state.skipped ?? []);
  if (must(guide.steps[state.step]).optional !== true) skipped.add(state.step);
  let to = state.step + 1;
  while (to < guide.steps.length && needsOneOf(guide, to, skipped)) {
    skipped.add(to);
    to += 1;
  }
  const list = [...skipped].sort((a, b) => a - b);
  if (to >= guide.steps.length)
    return list.length > 0
      ? pausedEnd(state, guide, list, effects)
      : finish(state, guide, effects);
  return { ...view(state, to, false, effects), skipped: list, trail: [] };
}

/** The end of the last step: done only when no step of this run was passed undone, else the paused end. */
function finish(
  state: LiveGuideRun,
  guide: LiveGuide,
  effects: LiveGuideEffect[],
): LiveGuideState {
  const skipped = skippedOf(state);
  if (skipped.length > 0) return pausedEnd(state, guide, skipped, effects);
  effects.push({ type: "completed", guide: state.guide });
  return { status: "done", guide: state.guide };
}

/**
 * One step forward: the step is done (a step passed undone and then done after "Back" is no longer undone); steps
 * after it that need a step still undone are passed.
 */
function forward(
  state: LiveGuideRun,
  guide: LiveGuide,
  by: "action" | "next",
  effects: LiveGuideEffect[],
): LiveGuideState {
  effects.push({
    type: "step-completed",
    guide: state.guide,
    step: state.step + 1,
    by,
  });
  const skipped = new Set(
    (state.skipped ?? []).filter((index) => index !== state.step),
  );
  let to = state.step + 1;
  while (to < guide.steps.length && needsOneOf(guide, to, skipped)) {
    skipped.add(to);
    to += 1;
  }
  const done: LiveGuideRun = {
    ...state,
    skipped: [...skipped].sort((a, b) => a - b),
    trail: [],
  };
  if (to >= guide.steps.length) return finish(done, guide, effects);
  return view(done, to, false, effects);
}

function valueHoldsOn(
  step: LiveGuideStep,
  observation: LiveGuideObservation,
): boolean {
  return (
    step.advanceOn.type === "value" &&
    step.target !== undefined &&
    Boolean(observation.holding?.has(step.target))
  );
}

/** What the page says of the running step, kept on the state for its buttons, and the address it stands at. */
function noted(
  state: LiveGuideRun,
  guide: LiveGuide,
  observation: LiveGuideObservation,
): LiveGuideRun {
  const step = must(guide.steps[state.step]);
  const endTrue = liveGuideStepAlreadyDone(step, observation);
  const valueHolds = valueHoldsOn(step, observation);
  const holdEnd = state.held ? endTrue : null;
  const inWindow =
    state.inWindow === true ||
    (step.target !== undefined &&
      Boolean(observation.inWindow?.has(step.target)));
  const stands =
    liveGuideStepStands(step, observation) || targetCovered(step, observation);
  const afterSignal = state.afterSignal === true && !stands;
  // Only a route with a parameter needs its address remembered: any other is an address by itself, or none.
  const address = guideAddressOf(observation.location);
  const addresses =
    stands &&
    step.route !== undefined &&
    !guideRouteIsAddress(step.route) &&
    state.addresses?.[state.step] !== address
      ? { ...(state.addresses ?? {}), [state.step]: address }
      : state.addresses;
  const following = guide.steps[state.step + 1];
  const nextReady =
    step.nextWhen === "next-stands" && following
      ? liveGuideStepStands(following, observation)
      : undefined;
  const later = guide.steps.slice(state.step + 1);
  const lastHere =
    later.length > 0 &&
    later.every((other) => liveGuidePassedHere(other, observation))
      ? true
      : undefined;
  const absentNow = new Set(state.absent ?? []);
  guide.steps.forEach((other, index) => {
    // Steps behind keep the mark they had when the guide left them: a control used and gone (View resolved after
    // its press) is a step done, not passed, and "Step N" never counts back.
    if (index <= state.step) return;
    if (liveGuidePassedHere(other, observation)) absentNow.add(index);
    else if (
      routeOk(other, observation) &&
      liveGuideStepStands(other, observation)
    )
      absentNow.delete(index);
  });
  const absentList = [...absentNow].sort((a, b) => a - b);
  const absent =
    absentList.join(",") === (state.absent ?? []).join(",")
      ? state.absent
      : absentList.length > 0
        ? absentList
        : undefined;
  if (
    state.endTrue === endTrue &&
    state.valueHolds === valueHolds &&
    state.holdEnd === holdEnd &&
    state.addresses === addresses &&
    (state.inWindow === true) === inWindow &&
    (state.afterSignal === true) === afterSignal &&
    state.nextReady === nextReady &&
    state.lastHere === lastHere &&
    state.absent === absent
  )
    return state;
  return {
    ...state,
    endTrue,
    valueHolds,
    holdEnd,
    addresses,
    inWindow,
    afterSignal,
    nextReady,
    lastHere,
    absent,
  };
}

/**
 * Whether the page passes a step in silence: a step that only reads a part of the page that is not there (the setup
 * checklist of an account past it, the acknowledgement of an incident with nothing to acknowledge).
 */
export function liveGuidePassedHere(
  step: LiveGuideStep,
  observation: LiveGuideObservation,
): boolean {
  if (step.passWhenAbsent !== true) return false;
  const shows = step.target;
  // Never while the page may still bring it (a detail loading): absence counts only once the page settled.
  // An opener on the page (the phone's "Filters" button) is the part, shown another way: never passed then.
  const opened = liveGuideOpenersOf(step).some(
    (opener) =>
      observation.present.has(opener) ||
      Boolean(observation.covered?.has(opener)),
  );
  return (
    shows !== undefined &&
    !opened &&
    observation.settled !== false &&
    routeOk(step, observation) &&
    !observation.present.has(shows) &&
    !observation.covered?.has(shows)
  );
}

/**
 * "Step N of M" as this account sees the guide (QA G2): a step the page passes because its part is not there
 * (`passWhenAbsent`) is left out of both numbers, so the last step shown is always "M of M".
 */
export function liveGuideStepCount(
  guide: LiveGuide,
  state: Pick<LiveGuideRun, "step" | "absent">,
): { n: number; total: number } {
  const absent = (state.absent ?? []).filter(
    (index) => index !== state.step && index < guide.steps.length,
  );
  return {
    n: state.step + 1 - absent.filter((index) => index < state.step).length,
    total: guide.steps.length - absent.length,
  };
}

/** The buttons of the running step's card, from what the page last said. */
export function liveGuideButtonsOf(
  guide: LiveGuide,
  state: LiveGuideRun,
): LiveGuideButtons {
  const step = must(guide.steps[state.step]);
  return liveGuideStepButtons(step, {
    first: state.step === 0,
    last:
      state.step === guide.steps.length - 1 ||
      state.lastHere === true ||
      step.endsWhenShown === true,
    held: state.held,
    endTrue: state.endTrue === true,
    valueHolds: state.valueHolds === true,
    nextReady: state.nextReady,
  });
}

/** How many screens the loop guard keeps: two back-and-forths between the same two screens fill it. */
const LOOP_TRAIL = 4;

/**
 * The loop guard (ticket 3 of 2026-12-09): the page moved the guide between the same two screens (step and card) a
 * second time with nothing completed: it stops alternating and shows the recoverable card ("loop").
 */
function guarded(before: LiveGuideRun, after: LiveGuideState): LiveGuideState {
  if (!liveGuideIsRunning(after)) return after;
  const key = `${after.step}:${after.status === "away" ? after.away : "card"}`;
  const was = `${before.step}:${before.status === "away" ? before.away : "card"}`;
  if (key === was) return after;
  const trail = [
    ...(before.trail && before.trail.length > 0 ? before.trail : [was]),
    key,
  ].slice(-LOOP_TRAIL);
  const [a, b, c, d] = trail;
  if (trail.length === LOOP_TRAIL && a === c && b === d && a !== b)
    return {
      ...after,
      status: "away",
      away: "loop",
      covered: false,
      trail: [],
    };
  return { ...after, trail };
}

function settle(
  state: LiveGuideRun,
  guide: LiveGuide,
  observation: LiveGuideObservation,
  effects: LiveGuideEffect[],
): LiveGuideState {
  // The loop card stays until the person chooses ("Back to step {m}", "Stop the guide").
  if (state.status === "away" && state.away === "loop") return state;
  const after = settleOnce(state, guide, observation, effects);
  // A step completed resets the trail: only moves with nothing done count.
  if (effects.some((effect) => effect.type === "step-completed")) return after;
  return guarded(state, after);
}

function settleOnce(
  state: LiveGuideRun,
  guide: LiveGuide,
  observation: LiveGuideObservation,
  effects: LiveGuideEffect[],
): LiveGuideState {
  // A step that only reads a part this page does not have is passed in silence (decision 8, ticket 15).
  if (
    state.status === "running" &&
    !state.held &&
    liveGuidePassedHere(must(guide.steps[state.step]), observation)
  ) {
    if (state.step >= guide.steps.length - 1)
      return finish(state, guide, effects);
    return settleOnce(
      noted(view(state, state.step + 1, false, effects), guide, observation),
      guide,
      observation,
      effects,
    );
  }
  const resolved = resolveLiveGuideStep(guide, state, observation);
  if (resolved.kind === "done") {
    effects.push({
      type: "step-completed",
      guide: state.guide,
      step: state.step + 1,
      by: "action",
    });
    return finish(state, guide, effects);
  }
  if (resolved.kind === "move") {
    if (resolved.step > state.step) {
      effects.push({
        type: "step-completed",
        guide: state.guide,
        step: state.step + 1,
        by: "action",
      });
      const skipped = (state.skipped ?? []).filter(
        (index) => index !== state.step,
      );
      const moved = noted(
        { ...view(state, resolved.step, false, effects), skipped, trail: [] },
        guide,
        observation,
      );
      // A step whose work already shows (`doneWhen`) is passed at once, never shown for one page change.
      const reached = must(guide.steps[resolved.step]);
      if (
        reached.doneWhen !== undefined &&
        observation.present.has(reached.doneWhen)
      )
        return settleOnce(moved, guide, observation, effects);
      return moved;
    }
    return noted(
      view(state, resolved.step, false, effects),
      guide,
      observation,
    );
  }
  const kept = noted(state, guide, observation);
  if (resolved.kind === "away")
    return kept.status === "away" && kept.away === "elsewhere" && !kept.covered
      ? kept
      : { ...kept, status: "away", away: "elsewhere", covered: false };
  const covered = resolved.covered === true;
  if (kept.status === "away" && !(kept.away === "missing" && resolved.wait))
    return { ...kept, status: "running", away: undefined, covered };
  return kept.covered === covered ? kept : { ...kept, covered };
}

/**
 * Where "Continue from step N" leads when step N is on another page: the step's own route when it has no parameter,
 * else the address the stopped run kept for it. `null` means the step's page cannot be reached from here; the picker
 * then offers "Start again" instead of "Continue" (decision 3).
 */
export function liveGuideResumeAddress(
  guide: LiveGuide,
  index: number,
  addresses?: Readonly<Record<number, string>>,
): string | null {
  const step = guide.steps[index];
  if (!step || step.route === undefined) return null;
  if (guideRouteIsAddress(step.route)) return step.route;
  const kept = addresses?.[index];
  return kept && guideAddressIsSafe(kept) ? kept : null;
}

/** Whether a stopped guide can be continued at `index`: its step needs no page, or its page can be reached. */
export function liveGuideCanResume(
  guide: LiveGuide,
  index: number,
  addresses?: Readonly<Record<number, string>>,
): boolean {
  const step = guide.steps[index];
  if (!step) return false;
  return (
    step.route === undefined ||
    liveGuideResumeAddress(guide, index, addresses) !== null
  );
}

/**
 * Where the away card's primary leads: the step's route when it has no parameter; else the last address of this run
 * that matched it; else the nearest earlier step that can be reached by an address ("Back to step {m}").
 */
export function liveGuideAwayAction(
  guide: LiveGuide,
  state: LiveGuideRun,
):
  | { kind: "go"; to: string }
  | { kind: "back"; step: number; to: string | null }
  | null {
  const addressOf = (index: number): string | null => {
    const step = must(guide.steps[index]);
    if (step.route !== undefined && guideRouteIsAddress(step.route))
      return step.route;
    return state.addresses?.[index] ?? null;
  };
  if (state.away !== "missing" && state.away !== "loop") {
    const own = addressOf(state.step);
    if (own) return { kind: "go", to: own };
  }
  // The part did not come: back to the step that sets it up (the last step it needs), on its own page when known.
  const needs = must(guide.steps[state.step]).needs ?? [];
  const setter =
    needs.length > 0
      ? guide.steps.findIndex((step) => step.id === needs[needs.length - 1])
      : -1;
  if (state.away === "missing" && setter >= 0 && setter < state.step)
    return { kind: "back", step: setter, to: addressOf(setter) };
  for (let index = state.step - 1; index >= 0; index -= 1) {
    const to = addressOf(index);
    if (to) return { kind: "back", step: index, to };
  }
  // The first step has nothing before it: the way back shows it again, where the person is.
  return { kind: "back", step: Math.max(0, state.step - 1), to: null };
}

/**
 * The reducer. Nothing of the card passes a commit step ("Next", "Do it for me" and "Skip" are never offered on one,
 * and the events are ignored there); "Do it for me" does a step only where `liveGuideNextDoes` allows; an event for
 * another guide than the running one is ignored.
 */
export function liveGuideReduce(
  state: LiveGuideState,
  event: LiveGuideEvent,
): LiveGuideTransition {
  const effects: LiveGuideEffect[] = [];
  const same = (guide: LiveGuide): boolean =>
    liveGuideIsRunning(state) && state.guide === guide.id;
  switch (event.type) {
    case "open-picker":
      return {
        state:
          state.status === "idle" || state.status === "done"
            ? { status: "picking" }
            : state,
        effects,
      };
    case "close-picker":
      return {
        state: state.status === "picking" ? LIVE_GUIDE_IDLE : state,
        effects,
      };
    case "start": {
      const { guide } = event;
      if (guide.steps.length === 0) return { state, effects };
      if (liveGuideIsRunning(state) && state.guide !== guide.id)
        effects.push({
          type: "stopped",
          guide: state.guide,
          step: state.step + 1,
        });
      const base: LiveGuideRun = {
        status: "running",
        guide: guide.id,
        step: 0,
        source: event.source,
        held: false,
        seen: [],
        addresses: event.addresses ?? {},
      };
      effects.push({ type: "started", guide: guide.id, source: event.source });
      if (event.fromStep !== undefined) {
        const from = Math.min(
          Math.max(Math.trunc(event.fromStep), 0),
          guide.steps.length - 1,
        );
        const resumed: LiveGuideRun = {
          ...view(base, from, true, effects),
          resumed: true,
        };
        if (!event.observation) return { state: resumed, effects };
        // "Continue from step N" opens step N on its own page (QA G3, decision 3): when the step's page is not this
        // one, the guide goes to it (its route, or the address this run kept) and settles there on arrival. It never
        // falls back to an earlier step of the page the picker happened to be on.
        const step = must(guide.steps[from]);
        const to =
          step.route !== undefined && !routeOk(step, event.observation)
            ? liveGuideResumeAddress(guide, from, event.addresses)
            : null;
        if (to) {
          effects.push({ type: "go", to });
          return { state: resumed, effects };
        }
        const first = noted(
          { ...resumed, holdEnd: null },
          guide,
          event.observation,
        );
        return {
          state: settle(first, guide, event.observation, effects),
          effects,
        };
      }
      if (!event.observation)
        return { state: view(base, 0, false, effects), effects };
      const start = liveGuideStartStep(guide, event.observation);
      const first = {
        ...view(base, start.step, start.held, effects),
        startedPast: start.step,
      };
      return { state: noted(first, guide, event.observation), effects };
    }
    case "observe": {
      if (!same(event.guide) || !liveGuideIsRunning(state))
        return { state, effects };
      return {
        state: settle(state, event.guide, event.observation, effects),
        effects,
      };
    }
    case "acted": {
      if (!same(event.guide) || state.status !== "running")
        return { state, effects };
      if (event.step !== undefined && event.step !== state.step)
        return { state, effects };
      const step = must(event.guide.steps[state.step]);
      // A click or a value ends its own step. A step that waits for a route, a target or a signal ends when the
      // page shows it: selecting "Save" is not yet "saved".
      if (step.advanceOn.type !== "click" && step.advanceOn.type !== "value")
        return { state, effects };
      return { state: forward(state, event.guide, "action", effects), effects };
    }
    case "signal": {
      if (!same(event.guide) || !liveGuideIsRunning(state))
        return { state, effects };
      const step = must(event.guide.steps[state.step]);
      if (
        step.advanceOn.type !== "done" ||
        step.advanceOn.signal !== event.signal
      )
        return { state, effects };
      // The signal comes from the mutation's success while what was saved may still be on the page (the dialog
      // that closes after it): the next step is held, released only when its end becomes true.
      const on = forward(
        { ...state, wrote: true },
        event.guide,
        "action",
        effects,
      );
      return {
        state: liveGuideIsRunning(on)
          ? { ...on, held: true, afterSignal: true }
          : on,
        effects,
      };
    }
    case "next": {
      if (!same(event.guide) || state.status !== "running")
        return { state, effects };
      const forwardButton = liveGuideButtonsOf(event.guide, state).forward;
      if (forwardButton !== "next" && forwardButton !== "finish")
        return { state, effects };
      const here = must(event.guide.steps[state.step]);
      if (here.endsWhenShown === true) {
        // The guide cannot go further here: the steps after this one are left undone, and it ends paused (decision 7).
        effects.push({
          type: "step-completed",
          guide: state.guide,
          step: state.step + 1,
          by: "next",
        });
        const rest = event.guide.steps
          .map((_, index) => index)
          .filter((index) => index > state.step);
        return {
          state: pausedEnd(
            state,
            event.guide,
            [...new Set([...(state.skipped ?? []), ...rest])].sort(
              (a, b) => a - b,
            ),
            effects,
          ),
          effects,
        };
      }
      const on = forward(state, event.guide, "next", effects);
      return {
        state:
          state.held && liveGuideIsRunning(on) ? { ...on, held: true } : on,
        effects,
      };
    }
    case "do": {
      if (!same(event.guide) || state.status !== "running")
        return { state, effects };
      const step = must(event.guide.steps[state.step]);
      if (
        liveGuideButtonsOf(event.guide, state).forward !== "do" ||
        step.commit === true
      )
        return { state, effects };
      const does = liveGuideNextDoes(step);
      if (does === "click-target" && step.target)
        effects.push({
          type: "do",
          action: "click-target",
          target: step.target,
        });
      else if (does === "navigate" && step.advanceOn.type === "route")
        effects.push({
          type: "do",
          action: "navigate",
          to: step.advanceOn.match,
        });
      else return { state, effects };
      if (step.advanceOn.type === "click")
        return { state: forward(state, event.guide, "next", effects), effects };
      return {
        state: {
          ...state,
          held: false,
          resumed: false,
          holdEnd: null,
          trail: [],
        },
        effects,
      };
    }
    case "skip": {
      if (!same(event.guide) || state.status !== "running")
        return { state, effects };
      if (!liveGuideButtonsOf(event.guide, state).skip)
        return { state, effects };
      return { state: passOn(state, event.guide, "skip", effects), effects };
    }
    case "later": {
      if (!same(event.guide) || !liveGuideIsRunning(state))
        return { state, effects };
      if (!liveGuideButtonsOf(event.guide, state).later)
        return { state, effects };
      return { state: passOn(state, event.guide, "later", effects), effects };
    }
    case "review-past": {
      if (
        !same(event.guide) ||
        state.status !== "running" ||
        !(state.startedPast && state.startedPast > 0)
      )
        return { state, effects };
      return {
        state: { ...view(state, 0, true, effects), trail: [] },
        effects,
      };
    }
    case "back": {
      if (!same(event.guide) || !liveGuideIsRunning(state) || state.step === 0)
        return { state, effects };
      const back: LiveGuideRun = {
        ...view(state, state.step - 1, true, effects),
        trail: [],
      };
      if (!event.observation) return { state: back, effects };
      return {
        state: settle(
          noted(back, event.guide, event.observation),
          event.guide,
          event.observation,
          effects,
        ),
        effects,
      };
    }
    case "go-back": {
      if (!same(event.guide) || !liveGuideIsRunning(state))
        return { state, effects };
      const to = Math.trunc(event.step);
      // Back to an earlier step; or, from the away card, the same step shown again (the first step has no other).
      if (
        to < 0 ||
        to > state.step ||
        (to === state.step && state.status !== "away")
      )
        return { state, effects };
      const action = liveGuideAwayAction(event.guide, state);
      if (action?.kind === "back" && action.step === to && action.to)
        effects.push({ type: "go", to: action.to });
      return {
        state: { ...view(state, to, true, effects), trail: [] },
        effects,
      };
    }
    case "lost": {
      if (state.status !== "running") return { state, effects };
      effects.push({
        type: "target-lost",
        guide: state.guide,
        step: state.step + 1,
      });
      return { state: { ...state, status: "away", away: "missing" }, effects };
    }
    case "stop": {
      if (liveGuideIsRunning(state))
        effects.push({
          type: "stopped",
          guide: state.guide,
          step: state.step + 1,
        });
      return { state: LIVE_GUIDE_IDLE, effects };
    }
    case "close-done":
      return {
        state: state.status === "done" ? LIVE_GUIDE_IDLE : state,
        effects,
      };
    default:
      return { state, effects };
  }
}

/**
 * The furthest step the card's own controls reach, the person doing every step that is theirs to do except a commit
 * step: "Next", "Do it for me" and "Skip" are tried on every step, held or not, whatever the page says, and where none
 * moves a step that is not a commit the person's own act is assumed. The proof that nothing of the card passes a
 * commit step: the index of the step it stops on, or the number of steps when the guide ends.
 */
export function liveGuideReachByNextAlone(guide: LiveGuide): number {
  let state = liveGuideReduce(LIVE_GUIDE_IDLE, {
    type: "start",
    guide,
    source: "picker",
  }).state;
  for (let turn = 0; turn < guide.steps.length * 4 + 4; turn += 1) {
    if (state.status !== "running") break;
    const before = state;
    const pages = [false, true].flatMap((held) =>
      [false, true].flatMap((endTrue) =>
        [false, true].map((valueHolds) => ({
          ...before,
          held,
          endTrue,
          valueHolds,
        })),
      ),
    );
    const tries: LiveGuideState[] = pages.flatMap((page) =>
      (["next", "do"] as const).map(
        (type) => liveGuideReduce(page, { type, guide }).state,
      ),
    );
    const moved = tries.find(
      (next) =>
        (next.status === "done" && !next.paused) ||
        (next.status === "running" && next.step > before.step),
    );
    if (moved) {
      state = moved;
      continue;
    }
    if (must(guide.steps[before.step]).commit === true) break;
    state =
      before.step + 1 >= guide.steps.length
        ? { status: "done", guide: guide.id }
        : view(before, before.step + 1, false, []);
  }
  return state.status === "done"
    ? guide.steps.length
    : state.status === "running"
      ? state.step
      : -1;
}

/**
 * Whether "I'll do it later" and "Skip this step" on every step of a guide ask the page for nothing (no `do`, no `go`),
 * never record the guide as completed when a step was left undone, and "I'll do it later" is ignored off a commit step.
 */
export function liveGuideLaterDoesNothing(guide: LiveGuide): boolean {
  return guide.steps.every((_, step) => {
    for (const held of [false, true]) {
      const at: LiveGuideRun = {
        status: "running",
        guide: guide.id,
        step,
        source: "picker",
        held,
        seen: [step],
        endTrue: held,
        valueHolds: held,
      };
      for (const type of ["later", "skip"] as const) {
        const out = liveGuideReduce(at, { type, guide });
        if (
          out.effects.some(
            (effect) => effect.type === "do" || effect.type === "go",
          )
        )
          return false;
        if (
          type === "later" &&
          must(guide.steps[step]).commit !== true &&
          out.state !== at
        )
          return false;
        const passedUndone =
          out.state !== at && must(guide.steps[step]).optional !== true;
        if (
          passedUndone &&
          out.effects.some((effect) => effect.type === "completed")
        )
          return false;
      }
    }
    return true;
  });
}
