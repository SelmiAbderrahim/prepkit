// Prompt 71 P7.2, ported from Pulsy `lib/guide/rules.ts`. The rules a type cannot hold: what "Do it for me" may do, which buttons a step's card shows, and what is wrong with
// a guide's definition (for a test's failure). Pure.
import { guideRouteIsAddress, guideRouteIsValid } from "./location";
import {
  LIVE_GUIDE_TARGETS,
  LIVE_GUIDE_TARGET_NAME,
  isLiveGuideSuccessTarget,
  isLiveGuideTarget,
} from "./targets";
import {
  LIVE_GUIDE_DOABLE_KINDS,
  LIVE_GUIDE_SIGNALS,
  type LiveGuide,
  type LiveGuideButtonContext,
  type LiveGuideButtons,
  type LiveGuideStep,
  type LiveGuideTargetKind,
} from "./types";

const OPENER_KINDS: readonly LiveGuideTargetKind[] = ["open", "nav"];

/** Whether "Do it for me" may do this step: never a commit step, only a target that opens or moves. */
export function liveGuideNextDoes(
  step: LiveGuideStep,
): "click-target" | "navigate" | null {
  if (step.commit === true) return null;
  const action = step.nextAction;
  if (action === "click-target")
    return step.target &&
      LIVE_GUIDE_DOABLE_KINDS.includes(LIVE_GUIDE_TARGETS[step.target])
      ? "click-target"
      : null;
  if (action === "navigate")
    return step.advanceOn.type === "route" &&
      guideRouteIsAddress(step.advanceOn.match)
      ? "navigate"
      : null;
  return null;
}

/**
 * The kind of a step for its card: `information` ("Next": nothing happens on the page), `doable` ("Do it for me"),
 * `person` (an act only the person can do) or `commit` (only the person, and "I'll do it later").
 */
export type LiveGuideStepKind = "information" | "doable" | "person" | "commit";

export function liveGuideStepKind(
  step: LiveGuideStep,
  context: Pick<
    LiveGuideButtonContext,
    "held" | "endTrue" | "valueHolds" | "nextReady"
  >,
): LiveGuideStepKind {
  if (step.commit === true) return "commit";
  // "Next" on a step that sets up the next one only once the next one stands (decision 8): until then the act is the person's.
  if (step.advanceOn.type === "manual")
    return step.nextWhen === "next-stands" && context.nextReady === false
      ? "person"
      : "information";
  // A step the person came back to, or resumed, whose act is done on the page: nothing is left to do.
  if (context.held && context.endTrue) return "information";
  if (step.advanceOn.type === "value" && context.valueHolds)
    return "information";
  if (liveGuideNextDoes(step) !== null) return "doable";
  return "person";
}

/**
 * The one answer to "which buttons does this step's card show"; the card draws it, the reducer obeys it. Every card
 * has a way forward (decision 8): a step only the person can do offers "Skip this step", or "Finish" when it is the last.
 */
export function liveGuideStepButtons(
  step: LiveGuideStep,
  context: LiveGuideButtonContext,
): LiveGuideButtons {
  const kind = liveGuideStepKind(step, context);
  const forward =
    kind === "information"
      ? context.last
        ? "finish"
        : "next"
      : kind === "doable"
        ? "do"
        : kind === "person" && context.last
          ? "finish"
          : null;
  return {
    back: !context.first,
    forward,
    skip: kind === "person" && !context.last,
    later: kind === "commit",
  };
}

/** Whether a card offers a way forward: never only "Back" (decision 8). */
export function liveGuideButtonsGoForward(buttons: LiveGuideButtons): boolean {
  return buttons.forward !== null || buttons.skip || buttons.later;
}

/** Whether a commit step ends by proof of success: the `appear` of a success target, or a signal. */
export function liveGuideCommitEndIsProof(step: LiveGuideStep): boolean {
  if (step.advanceOn.type === "done")
    return (LIVE_GUIDE_SIGNALS as readonly string[]).includes(
      step.advanceOn.signal,
    );
  return (
    step.advanceOn.type === "appear" &&
    isLiveGuideSuccessTarget(step.advanceOn.target)
  );
}

const STEP_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** What is wrong with a guide's definition, in words for a test's failure. Empty when the guide is sound. */
export function liveGuideIssues(guide: LiveGuide): string[] {
  const issues: string[] = [];
  const seen = new Set<string>();
  if (guide.steps.length === 0) issues.push(`${guide.id}: no step`);
  for (const step of guide.steps) {
    const at = `${guide.id}/${step.id}`;
    if (!STEP_ID.test(step.id))
      issues.push(`${at}: the step id is not lower-case kebab-case`);
    if (seen.has(step.id)) issues.push(`${at}: the step id is used twice`);
    seen.add(step.id);
    if (step.target !== undefined && !isLiveGuideTarget(step.target))
      issues.push(
        `${at}: target "${String(step.target)}" is not in the registry`,
      );
    const kind =
      step.target && isLiveGuideTarget(step.target)
        ? LIVE_GUIDE_TARGETS[step.target]
        : null;
    const raw = step as { commit?: boolean; nextAction?: string };
    if (kind === "commit" && raw.commit !== true)
      issues.push(`${at}: a commit target in a step that is not commit: true`);
    if (
      raw.commit === true &&
      raw.nextAction !== undefined &&
      raw.nextAction !== "none"
    )
      issues.push(`${at}: a commit step with a nextAction`);
    if (raw.commit === true && step.advanceOn.type === "manual")
      issues.push(`${at}: a commit step cannot end by "Next"`);
    else if (raw.commit === true && !liveGuideCommitEndIsProof(step))
      issues.push(
        `${at}: a commit step ends only by a success target or a signal raised from the mutation's success`,
      );
    if (
      step.advanceOn.type === "done" &&
      !(LIVE_GUIDE_SIGNALS as readonly string[]).includes(step.advanceOn.signal)
    )
      issues.push(
        `${at}: signal "${String(step.advanceOn.signal)}" is not in LIVE_GUIDE_SIGNALS`,
      );
    if (step.opener !== undefined) {
      const openerKind: LiveGuideTargetKind | null = isLiveGuideTarget(
        step.opener,
      )
        ? LIVE_GUIDE_TARGETS[step.opener]
        : null;
      if (!openerKind || !OPENER_KINDS.includes(openerKind))
        issues.push(
          `${at}: opener "${String(step.opener)}" is not a target of kind open or nav`,
        );
      if (!step.target) issues.push(`${at}: an opener without a target`);
    }
    if (raw.commit === true && step.optional)
      issues.push(`${at}: a commit step cannot be optional`);
    if (
      raw.nextAction === "click-target" &&
      (!kind || !LIVE_GUIDE_DOABLE_KINDS.includes(kind))
    )
      issues.push(
        `${at}: nextAction "click-target" on a target that is not nav, tab or open`,
      );
    if (
      raw.nextAction === "navigate" &&
      !(
        step.advanceOn.type === "route" &&
        guideRouteIsAddress(step.advanceOn.match)
      )
    )
      issues.push(
        `${at}: nextAction "navigate" needs a step that ends on a route without a parameter`,
      );
    if (
      (step.advanceOn.type === "click" || step.advanceOn.type === "value") &&
      !step.target
    )
      issues.push(`${at}: ends by "${step.advanceOn.type}" without a target`);
    if (
      step.advanceOn.type === "appear" &&
      !isLiveGuideTarget(step.advanceOn.target)
    )
      issues.push(`${at}: waits for a target that is not in the registry`);
    if (
      step.advanceOn.type === "route" &&
      !guideRouteIsValid(step.advanceOn.match)
    )
      issues.push(
        `${at}: ends on a route that is not a PrepKit template with only panel/tab`,
      );
    if (step.route !== undefined && !guideRouteIsValid(step.route))
      issues.push(
        `${at}: the route is not a PrepKit template with only panel/tab`,
      );
    const earlier = guide.steps
      .slice(0, guide.steps.indexOf(step))
      .map((other) => other.id);
    for (const need of step.needs ?? [])
      if (!earlier.includes(need))
        issues.push(`${at}: needs "${need}", which is not an earlier step`);
    if (step.nextWhen !== undefined && step.advanceOn.type !== "manual")
      issues.push(`${at}: nextWhen on a step that "Next" does not end`);
    if (
      step.nextWhen !== undefined &&
      guide.steps.indexOf(step) === guide.steps.length - 1
    )
      issues.push(`${at}: nextWhen on the last step`);
    // A step the person acts on may be passed when its control is absent (nothing to acknowledge, no "View resolved"
    // with incidents open) only when no later step needs it, so passing it never hides a prerequisite (ticket 19).
    const neededLater = guide.steps
      .slice(guide.steps.indexOf(step) + 1)
      .some((other) => other.needs?.includes(step.id));
    if (
      step.passWhenAbsent &&
      (raw.commit === true || step.advanceOn.type !== "manual") &&
      neededLater
    )
      issues.push(`${at}: passWhenAbsent on an action a later step needs`);
    if (step.endsWhenShown && !step.passWhenAbsent)
      issues.push(`${at}: endsWhenShown without passWhenAbsent`);
    if (step.endsWhenShown && step.advanceOn.type !== "manual")
      issues.push(`${at}: endsWhenShown on a step that "Next" does not end`);
    if (step.doneWhen !== undefined && !isLiveGuideTarget(step.doneWhen))
      issues.push(
        `${at}: doneWhen reads target "${String(step.doneWhen)}", which is not in the registry`,
      );
  }
  if (guide.next === guide.id)
    issues.push(`${guide.id}: its next guide is itself`);
  return issues;
}

/** The target names that do not follow `<area>.<meaning>`. */
export function liveGuideTargetNameIssues(): string[] {
  return Object.keys(LIVE_GUIDE_TARGETS).filter(
    (name) => !LIVE_GUIDE_TARGET_NAME.test(name),
  );
}
