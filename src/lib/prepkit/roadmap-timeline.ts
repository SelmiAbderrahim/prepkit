import { LICENSE_REGISTRY } from "./registries";
import {
  type StepTreeNode,
  nodeInputId,
  roadmapSteps,
  stepsUnder,
} from "./roadmap-steps";

/**
 * Prompt 66: the guided-timeline view of a roadmap. Everything here is
 * derived at render time from the single step model in `roadmap-steps.ts`
 * (the root is never a step), so the hero chip, the sidebar, the mobile bar
 * and the numbered path always count the same steps. Nothing here edits
 * stored roadmap, listing or editorial text.
 */

export type TimelineStep = {
  id: string;
  title: string;
  /** 1-based position among the roadmap's steps, in page order. */
  number: number;
  /** Readable anchor, e.g. `step-3-databases-and-sql`. */
  anchor: string;
  /** Id of the nearest group (a node with children), if any. */
  groupId: string | null;
  /** Id of the top-level group the step sits in (the sidebar section). */
  sectionId: string | null;
};

export type TimelineGroup = {
  id: string;
  title: string;
  stepIds: string[];
};

const SLUG_MAX = 48;

/**
 * Lowercase ASCII slug of a step title. Step titles keep their source
 * language, so the slug is the same on every locale. Titles without Latin
 * letters or digits give an empty slug (the anchor is then `step-<n>`).
 */
export function stepSlug(title: string): string {
  const ascii = title
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (ascii.length <= SLUG_MAX) return ascii;
  const cut = ascii.slice(0, SLUG_MAX);
  const dash = cut.lastIndexOf("-");
  return (dash > 0 ? cut.slice(0, dash) : cut).replace(/-+$/g, "");
}

/** `step-<n>-<slug>`; unique within a page because `n` is unique. */
export function stepAnchor(number: number, title: string): string {
  const slug = stepSlug(title);
  return slug ? `step-${number}-${slug}` : `step-${number}`;
}

/** Every step of the roadmap, numbered continuously in page order. */
export function timelineSteps(root: StepTreeNode): TimelineStep[] {
  const groupOf = new Map<string, { group: string; section: string }>();
  const visit = (node: StepTreeNode, section: string | null) => {
    for (const child of node.children) {
      if (child.children.length) visit(child, section ?? child.id);
      else if (section) groupOf.set(child.id, { group: node.id, section });
    }
  };
  visit(root, null);
  return roadmapSteps(root).map((step, index) => ({
    id: step.id,
    title: step.title,
    number: index + 1,
    anchor: stepAnchor(index + 1, step.title),
    groupId: groupOf.get(step.id)?.group ?? null,
    sectionId: groupOf.get(step.id)?.section ?? null,
  }));
}

/** Nodes with children below the root, in page order (nested included). */
export function timelineGroups(root: StepTreeNode): TimelineGroup[] {
  const out: TimelineGroup[] = [];
  const visit = (node: StepTreeNode) => {
    for (const child of node.children) {
      if (!child.children.length) continue;
      out.push({
        id: child.id,
        title: child.title,
        stepIds: stepsUnder(child).map((step) => step.id),
      });
      visit(child);
    }
  };
  visit(root);
  return out;
}

/**
 * The step a URL fragment names: a readable `#step-<n>-<slug>` anchor, a
 * legacy `#roadmap-node-<uuid>` anchor (prompt 64 practice links), or a
 * `#step-<n>` whose slug no longer matches (the number still decides).
 */
export function resolveStepHash(
  hash: string,
  steps: readonly Pick<TimelineStep, "id" | "number" | "anchor">[],
): string | null {
  let value = hash.startsWith("#") ? hash.slice(1) : hash;
  try {
    value = decodeURIComponent(value);
  } catch {
    return null;
  }
  if (!value) return null;
  const legacy = nodeInputId("");
  if (value.startsWith(legacy)) {
    const id = value.slice(legacy.length);
    return steps.some((step) => step.id === id) ? id : null;
  }
  const exact = steps.find((step) => step.anchor === value);
  if (exact) return exact.id;
  const match = /^step-(\d+)(?:-|$)/.exec(value);
  if (!match) return null;
  const number = Number(match[1]);
  return steps.find((step) => step.number === number)?.id ?? null;
}

/**
 * Sum of the steps' reviewed `effortHours`, or null when any step lacks a
 * value (or there are no steps): the hero never estimates a missing number.
 */
export function totalEffortHours(
  steps: readonly { effortHours: number | null }[],
): number | null {
  if (!steps.length) return null;
  let total = 0;
  for (const step of steps) {
    if (typeof step.effortHours !== "number" || !(step.effortHours > 0))
      return null;
    total += step.effortHours;
  }
  return total;
}

/**
 * Prompt 68: the editorial starter subset of a roadmap's steps, in page
 * order. Empty for a roadmap without a starter track (derived roadmaps and
 * roadmaps an editor left out).
 */
export function starterSteps<T extends { starter?: boolean }>(
  steps: readonly T[],
): T[] {
  return steps.filter((step) => step.starter === true);
}

/** Summed starter hours, or null without starter steps or with a gap. */
export function starterEffortHours(
  steps: readonly { starter?: boolean; effortHours: number | null }[],
): number | null {
  return totalEffortHours(starterSteps(steps));
}

/** The hero's step and hour chips for whichever step set is active. */
export function pathChipValues(
  steps: readonly { effortHours: number | null }[],
): { steps: number; hours: number | null } {
  return { steps: steps.length, hours: totalEffortHours(steps) };
}

/**
 * Steps shown for the active path. The starter path keeps every step the
 * member already completed, so choosing it never hides finished work.
 */
export function visibleStepIds(
  stepIds: readonly string[],
  path: "full" | "starter",
  starterIds: ReadonlySet<string>,
  completed: ReadonlySet<string>,
): string[] {
  if (path === "full" || starterIds.size === 0) return [...stepIds];
  return stepIds.filter((id) => starterIds.has(id) || completed.has(id));
}

export type ChipResource = {
  priceModel?: string | null;
  license?: string | null;
};

/** A recorded license PrepKit may redistribute (not the link-only marker). */
export function isOpenLicense(license: string | null | undefined): boolean {
  if (!license) return false;
  return LICENSE_REGISTRY.some(
    (entry) => entry.id === license && entry.embeddable,
  );
}

/**
 * The "Free, openly licensed sources" chip renders only when it is true of
 * every linked resource on the page: at least one resource, each with price
 * model `free` and a recorded open license. A resource with an unknown
 * price (a question or an external link) makes the claim unprovable, so
 * the chip is omitted.
 */
export function allSourcesFreeAndOpen(
  resources: readonly ChipResource[],
): boolean {
  return (
    resources.length > 0 &&
    resources.every(
      (resource) =>
        resource.priceModel === "free" && isOpenLicense(resource.license),
    )
  );
}

export type HeroAction =
  | { kind: "start"; stepId: string }
  | { kind: "continue"; stepId: string }
  | { kind: "review"; stepId: string }
  | { kind: "none" };

/**
 * The hero button: "Start: <first step>" with no progress, "Continue:
 * <first unfinished step>" part-way, "Review the path" (step 1) when every
 * step is done.
 */
export function heroAction(
  stepIds: readonly string[],
  completed: ReadonlySet<string>,
): HeroAction {
  const first = stepIds[0];
  if (!first) return { kind: "none" };
  const next = stepIds.find((id) => !completed.has(id));
  if (!next) return { kind: "review", stepId: first };
  const anyDone = stepIds.some((id) => completed.has(id));
  return anyDone
    ? { kind: "continue", stepId: next }
    : { kind: "start", stepId: next };
}

/** The first unfinished step, or null when all are done. */
export function currentStepId(
  stepIds: readonly string[],
  completed: ReadonlySet<string>,
): string | null {
  return stepIds.find((id) => !completed.has(id)) ?? null;
}

export type StepStatus = "done" | "current" | "todo";

export function stepStatus(
  id: string,
  completed: ReadonlySet<string>,
  current: string | null,
): StepStatus {
  if (completed.has(id)) return "done";
  return id === current ? "current" : "todo";
}

/**
 * Which step cards are open. By default one card is open at a time;
 * "Expand all" suspends that rule until "Collapse all".
 */
export type OpenState = { open: ReadonlySet<string>; all: boolean };

export function openOnly(id: string | null): OpenState {
  return { open: new Set(id ? [id] : []), all: false };
}

export function toggleOpen(state: OpenState, id: string): OpenState {
  if (state.open.has(id)) {
    const open = new Set(state.open);
    open.delete(id);
    return { open, all: state.all };
  }
  if (state.all) return { open: new Set([...state.open, id]), all: true };
  return { open: new Set([id]), all: false };
}

/** Opens `id` without closing others in expand-all mode. */
export function revealStep(state: OpenState, id: string): OpenState {
  if (state.open.has(id)) return state;
  return state.all ? toggleOpen(state, id) : openOnly(id);
}

export function expandAll(ids: readonly string[]): OpenState {
  return { open: new Set(ids), all: true };
}

export function collapseAll(): OpenState {
  return { open: new Set(), all: false };
}

/**
 * After a step is marked done: in one-open mode it closes and the next
 * unfinished step opens; in expand-all mode nothing moves.
 */
export function afterMarkedDone(
  state: OpenState,
  next: string | null,
): OpenState {
  return state.all ? state : openOnly(next);
}

/**
 * Scroll-spy choice: the first step in page order that intersects the
 * observation band; if none does, the previous choice stays.
 */
export function pickActiveStep(
  order: readonly string[],
  visible: ReadonlySet<string>,
  previous: string | null,
): string | null {
  for (const id of order) if (visible.has(id)) return id;
  return previous;
}

function normalizeText(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("en")
    .replace(/[\s ]+/g, " ")
    .trim();
}

export type AboutParagraph = { text: string; marker?: string };
export type AboutSection = { heading: string; bodies: AboutParagraph[] };

/**
 * "About this roadmap" merges the editorial sections and the generated
 * reading paragraphs (prompt 66 PR-5). Sections with the same heading
 * (case and spacing ignored) render once under the first spelling, and an
 * identical paragraph renders once. Order is first appearance. `marker`
 * tags a generated paragraph for tests and styling.
 */
export function mergeAboutSections(
  sections: readonly { heading: string; body: string; marker?: string }[],
): AboutSection[] {
  const out: AboutSection[] = [];
  const byHeading = new Map<string, AboutSection>();
  for (const section of sections) {
    const key = normalizeText(section.heading);
    let target = byHeading.get(key);
    if (!target) {
      target = { heading: section.heading.trim(), bodies: [] };
      byHeading.set(key, target);
      out.push(target);
    }
    const text = section.body.trim();
    if (
      text &&
      !target.bodies.some(
        (seen) => normalizeText(seen.text) === normalizeText(text),
      )
    )
      target.bodies.push(
        section.marker ? { text, marker: section.marker } : { text },
      );
  }
  return out;
}

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "the",
  "of",
  "to",
  "in",
  "on",
  "for",
  "with",
  "how",
  "you",
  "your",
  "is",
  "are",
  "be",
  "it",
  "its",
  "one",
  "by",
  "or",
  "at",
]);

function contentWords(value: string): Set<string> {
  return new Set(
    normalizeText(value)
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(" ")
      .filter((word) => word && !STOP_WORDS.has(word)),
  );
}

/** Repeat threshold: share of content words two sentences have in common. */
export const REPEAT_THRESHOLD = 0.7;

/**
 * True when a step's description says the same thing as its learning
 * outcome: identical after normalization, one contains the other, or the
 * two share at least 70% of their content words (Jaccard). Only original
 * PrepKit text is ever hidden by this rule; derived source text is always
 * shown (the caller checks the roadmap origin).
 */
export function descriptionRepeatsOutcome(
  description: string | null | undefined,
  outcome: string | null | undefined,
): boolean {
  if (!description?.trim() || !outcome?.trim()) return false;
  const a = normalizeText(description).replace(/[.!?]+$/, "");
  const b = normalizeText(outcome).replace(/[.!?]+$/, "");
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const left = contentWords(a);
  const right = contentWords(b);
  if (!left.size || !right.size) return false;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / (left.size + right.size - shared) >= REPEAT_THRESHOLD;
}
