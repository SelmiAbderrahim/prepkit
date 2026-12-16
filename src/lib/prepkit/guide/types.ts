// The live guide's data ("Guide me", prompt 71 P7.2, ported from Pulsy `lib/guide/types.ts`): pure data and pure
// rules, no word of any language. The engine, the catalogue, the picker and the public help pages read it.
import type { LiveGuideId } from "./ids";
import type { LiveGuideTarget } from "./targets";

/**
 * What a target is, which decides what the guide may do with it. `commit` saves, sends, pays, deletes, submits or
 * confirms: the guide points at it and never presses it.
 */
export const LIVE_GUIDE_TARGET_KINDS = [
  "nav",
  "tab",
  "open",
  "field",
  "region",
  "commit",
] as const;
export type LiveGuideTargetKind = (typeof LIVE_GUIDE_TARGET_KINDS)[number];

/** The kinds "Do it for me" may act on: they open or move, and write nothing. */
export const LIVE_GUIDE_DOABLE_KINDS: readonly LiveGuideTargetKind[] = [
  "nav",
  "tab",
  "open",
];

/** The predicates a `value` step ends by: a closed list, never a function in the data. */
export const LIVE_GUIDE_VALUE_PREDICATES = [
  "filled",
  "checked",
  "chosen",
] as const;
export type LiveGuideValuePredicate =
  (typeof LIVE_GUIDE_VALUE_PREDICATES)[number];

/** How a step ends. */
export type LiveGuideAdvance =
  /** The person selects the target. */
  | { type: "click" }
  /** The person lands on a route template (`/listings/:slug`), without the locale prefix. */
  | { type: "route"; match: string }
  /** Another target is on the page (a dialog opened, a saved state shown). */
  | { type: "appear"; target: LiveGuideTarget }
  /** The target holds a value. */
  | { type: "value"; valid: LiveGuideValuePredicate }
  /** "Next". */
  | { type: "manual" }
  /**
   * The page said the step's write succeeded: `guideDid('<signal>')` from its mutation's success path. With the
   * `appear` of a success target, the only end of a commit step.
   */
  | { type: "done"; signal: LiveGuideSignal };

/**
 * What a page says through `guideDid` when a write a guide waits for has succeeded: a closed list, raised only from a
 * mutation's success path, never from a click.
 */
export const LIVE_GUIDE_SIGNALS = [
  "data-exported",
  "favorite-saved",
  "flashcard-marked",
  "job-added",
  "practice-started",
  "roadmap-step-tracked",
  "submission-sent",
] as const;
export type LiveGuideSignal = (typeof LIVE_GUIDE_SIGNALS)[number];

export const LIVE_GUIDE_PLACEMENTS = [
  "auto",
  "top",
  "bottom",
  "start",
  "end",
] as const;
export type LiveGuidePlacement = (typeof LIVE_GUIDE_PLACEMENTS)[number];

interface LiveGuideStepBase {
  /** Lower-case kebab-case, unique in its guide: the key of its own sentence. */
  id: string;
  /** The written step it belongs to: a step id of the help topic of the same id. */
  topicStep: string;
  /** What the cutout shows. None: a centred card. */
  target?: LiveGuideTarget;
  /**
   * What opens the target when it is not on the page (the phone's "Filters" button). While the target is absent and
   * the opener is there, the cutout is on the opener. Its kind is `open` or `nav`.
   */
  opener?: LiveGuideTarget;
  /**
   * The route template the step happens on, without the locale prefix: a path with `:param` segments, and optionally
   * `?panel=<value>` or `?tab=<value>`. No other search parameter is ever read (`location.ts`).
   */
  route?: string;
  advanceOn: LiveGuideAdvance;
  /** The person uses what the target opens over the page (a list): those popups are lit with the target. */
  allowOutside?: boolean;
  placement?: LiveGuidePlacement;
  /** The step may be passed without doing it, and the page passes it by itself once the next step stands. */
  optional?: boolean;
  /** The earlier steps (their ids) this step cannot stand without. */
  needs?: readonly string[];
  /** "Next" sets up the following step: it is offered only once the following step stands on the page. */
  nextWhen?: "next-stands";
  /** The step only reads what is on the page and has nothing to show when its part is absent: passed in silence. */
  passWhenAbsent?: boolean;
  /** The step says the guide cannot go further on this account: shown only when its target is, it offers Finish. */
  endsWhenShown?: boolean;
  /** A part of the page that shows only once this step's work exists: while it shows, the step is already done. */
  doneWhen?: LiveGuideTarget;
  /** The person does this step with the keyboard inside its target: the card leaves the focus there. */
  keyboard?: boolean;
}

/**
 * A step. `commit: true` is a step on a control that saves, sends, pays, deletes, submits or confirms: it has no "Next"
 * and nothing the guide could do for the person; a `nextAction` other than `'none'` beside `commit: true` does not
 * compile.
 */
export type LiveGuideStep = LiveGuideStepBase &
  (
    | { commit: true; nextAction?: "none" }
    | {
        commit?: false;
        /** What "Do it for me" does: select the target, or go to the parameterless route the step ends on. */
        nextAction?: "click-target" | "navigate" | "none";
      }
  );

/** What a guide needs before it can be followed: a closed list, each answered from facts the server already sent. */
export const LIVE_GUIDE_PRECONDITIONS = ["targetedPrep"] as const;
export type LiveGuidePrecondition = (typeof LIVE_GUIDE_PRECONDITIONS)[number];

export interface LiveGuide {
  /** The topic's id (its English slug): its group, title and steps come from the topic. */
  id: LiveGuideId;
  /** Keys of `prepkit.guide.keywords.<key>`, searched with the title. */
  keywords: readonly string[];
  preconditions?: readonly LiveGuidePrecondition[];
  /** Offered on the done card. */
  next?: LiveGuideId;
  steps: readonly LiveGuideStep[];
}

/** How long a step's target must be missing, on a page that is no longer arriving, before the guide moves back. */
export const LIVE_GUIDE_SETTLE_MS = 400;

/** How long a step's target may be missing before the card says where to go. */
export const LIVE_GUIDE_LOST_AFTER_MS = 4000;

/** How long after the card took the focus a focus move the person did not cause is taken back to the card. */
export const LIVE_GUIDE_FOCUS_RECLAIM_MS = 1000;

/**
 * The buttons of a step's card: "Back" on every step but the first, then at least one way forward: "Next", "Finish"
 * or "Do it for me"; "Skip this step" on a step only the person can do ("Finish" instead on the last one); "I'll do it
 * later" on a commit step. No card offers only "Back". "Next" never does anything on the page.
 */
export interface LiveGuideButtons {
  back: boolean;
  forward: "next" | "finish" | "do" | null;
  skip: boolean;
  later: boolean;
}

/** What the page says of the running step, for its buttons. */
export interface LiveGuideButtonContext {
  first: boolean;
  last: boolean;
  /** The person came back to the step, or resumed it. */
  held: boolean;
  /** What ends the step is true on the page now. */
  endTrue: boolean;
  /** The step's value holds on the page now (a `value` step). */
  valueHolds: boolean;
  /** A `nextWhen` step: the following step stands on the page now. Absent: taken as true. */
  nextReady?: boolean;
}
