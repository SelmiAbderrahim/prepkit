// What the eager bundle may hold of the live guide (prompt 71 P7.2, ported from Pulsy `lib/guide/entry.ts`): the
// target attribute and its writer, the page signal, and the deep link's parameter and shape. Nothing here imports a
// value from the list of guides or the topics: a module the entry imports is in the entry whole.
// `entry-imports.test.ts` holds this file (and the other entry modules) to that.
import type { LiveGuideTarget } from "./targets";
import type { LiveGuideSignal } from "./types";

/** The attribute that names a target. Never a class or a test id. */
export const GUIDE_ATTRIBUTE = "data-guide";

/**
 * Marks a part of the page the guide never focuses, reads, fills or presses: the BYOK key area. The guide may draw a
 * ring around it; focus moves, "Do it for me", value reads and Tab hand-offs all skip what is inside it.
 */
export const GUIDE_HANDS_OFF_ATTRIBUTE = "data-guide-hands-off";

/** The props that name a target on a component: `<div {...guideTarget('search.results')} />`. */
export function guideTarget(name: LiveGuideTarget): {
  "data-guide": LiveGuideTarget;
} {
  return { [GUIDE_ATTRIBUTE]: name } as { "data-guide": LiveGuideTarget };
}

/** The props of the key area: the guide's hands stay off it (`GUIDE_HANDS_OFF_ATTRIBUTE`). */
export function guideHandsOff(): { "data-guide-hands-off": "" } {
  return { [GUIDE_HANDS_OFF_ATTRIBUTE]: "" } as {
    "data-guide-hands-off": "";
  };
}

/** The query parameter of the deep link `/<locale>/member?guide=<id>`. */
export const GUIDE_LINK_PARAM = "guide";

/** Whether a value has the shape of a guide id; the lazy runtime then says whether it is a live guide. */
export function guideLinkValue(value: unknown): string | undefined {
  return typeof value === "string" &&
    value.length <= 80 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
    ? value
    : undefined;
}

type GuideSignalListener = (signal: LiveGuideSignal) => void;
let signalListener: GuideSignalListener | null = null;

/**
 * The page says a write a guide may wait for has succeeded: called from the mutation's success path, never from a
 * click, with a name of `LIVE_GUIDE_SIGNALS`. A no-op while no guide runs. With `guideTarget` it is the only change a
 * guide makes to a component.
 */
export function guideDid(signal: LiveGuideSignal): void {
  signalListener?.(signal);
}

/** The running guide listens to `guideDid`; `null` stops listening. One listener at a time. */
export function listenToGuideSignals(
  listener: GuideSignalListener | null,
): void {
  signalListener = listener;
}

/** The "Guide me" button's id: the picker and a stopped guide give the focus back to it. */
export const GUIDE_LAUNCHER_ID = "pk-guide-launcher";
