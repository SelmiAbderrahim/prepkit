// Prompt 71 P7.2, ported from Pulsy `lib/guide/focus.ts`. Decision 5 of 2026-12-09: the focus follows the task. The card takes the focus when its step opens only on a step the
// person does not do with the keyboard inside its target: never on a field, a step that ends by a typed or chosen value,
// or a step whose sentence asks for typing or arrow keys (`keyboard`). There the focus stays in the target and the live
// region says the step; Tab from the card's last control and F6 move between the two.
import type { LiveGuideStep, LiveGuideTargetKind } from "./types";

export function liveGuideTakesFocus(
  step: LiveGuideStep,
  kind: LiveGuideTargetKind | undefined,
): boolean {
  if (step.commit === true) return true;
  if (step.keyboard === true) return false;
  if (kind === "field") return false;
  if (step.advanceOn.type === "value") return false;
  return true;
}
