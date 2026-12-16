/**
 * Prompt 68: the path picker at `/roadmaps/start`. A short questionnaire
 * suggests which PrepKit roadmap to start with and an honest time estimate.
 *
 * Pure and deterministic: the same answers and roadmap index always give
 * the same suggestion, ties broken by slug. Every number comes from the
 * index (step counts and PrepKit's own `effortHours`), never a constant.
 * Nothing here stores, logs or sends an answer anywhere.
 */

import { PREPKIT_PATHS } from "./navigation";

export const PATH_PICKER_PATH = PREPKIT_PATHS.roadmapStart;
export const PATH_EXPERIENCE = ["new", "some", "experienced"] as const;
export const PATH_HOURS_PER_WEEK = [3, 6, 10, 15] as const;
export const PATH_FOCUS = [
  "coding",
  "system-design",
  "behavioral",
  "role-skills",
] as const;
export const PATH_PICKER_FIELDS = [
  "role",
  "experience",
  "hours",
  "focus",
] as const;
/** At most this many other roadmaps are offered beside the suggestion. */
export const PATH_ALTERNATES = 2;

export type PathExperience = (typeof PATH_EXPERIENCE)[number];
export type PathHoursPerWeek = (typeof PATH_HOURS_PER_WEEK)[number];
export type PathFocus = (typeof PATH_FOCUS)[number];
export type PathPickerField = (typeof PATH_PICKER_FIELDS)[number];

export type PathAnswers = {
  role: string;
  experience: PathExperience;
  hoursPerWeek: PathHoursPerWeek;
  focus: PathFocus;
};

/** What the scorer reads from one approved roadmap with a public URL. */
export type PathRoadmap = {
  slug: string;
  title: string;
  /** Locale-less canonical path (role page or roadmap page). */
  href: string;
  roleId: string;
  topicId: string | null;
  origin: "original" | "derived";
  /** True when a role directory page embeds it (its curated roadmap). */
  rolePage: boolean;
  stepCount: number;
  starterStepCount: number;
  /** Summed step hours, or null when any step lacks an estimate. */
  stepEffortHours: number | null;
  starterEffortHours: number | null;
};

export type PathReason = "roleAndFocus" | "role" | "focus";

/**
 * Prompt 70 P2-5: which part of the roadmap the answers point to.
 * `starter`: a newcomer begins with the starter steps; `full`: every step;
 * `afterStarter`: someone who covered most of the material skips the
 * starter steps and starts at the first step after them.
 */
export type PathScope = "starter" | "full" | "afterStarter";

export type PathSuggestion = {
  slug: string;
  title: string;
  href: string;
  origin: "original" | "derived";
  reason: PathReason;
  /** Start with the starter path (a newcomer, and the roadmap has one). */
  starter: boolean;
  scope: PathScope;
  /** 1-based step to start at (after the starter steps when skipped). */
  startStep: number;
  /** Steps of the suggested path (starter or full). */
  steps: number;
  /** Hours of the suggested path, null when PrepKit has no estimate. */
  hours: number | null;
  /** `ceil(hours / hoursPerWeek)`, null without hours. */
  weeks: number | null;
};

export type PathPickerResult = {
  primary: PathSuggestion;
  alternates: PathSuggestion[];
  /**
   * Prompt 70 P2-5: for a system design or behavioral focus, PrepKit's
   * dedicated roadmap for it as a second place to start, whatever the role.
   * Null when the focus has no dedicated roadmap or it is already primary.
   */
  focusPick: PathSuggestion | null;
  /** The answers the explanation repeats back. */
  experience: PathExperience;
  focus: PathFocus;
};

const FOCUS_TOPICS: Record<PathFocus, readonly string[]> = {
  coding: [],
  "system-design": ["system-design"],
  behavioral: ["behavioral"],
  "role-skills": [],
};

/** Roles that have at least one approved roadmap, sorted by id. */
export function pathPickerRoles(roadmaps: readonly PathRoadmap[]): string[] {
  return [...new Set(roadmaps.map((roadmap) => roadmap.roleId))].sort();
}

function focusMatches(roadmap: PathRoadmap, answers: PathAnswers): boolean {
  if (answers.focus === "coding")
    // The general coding plans live on the software engineer role, and a
    // role's own general roadmap opens with its coding round.
    return (
      roadmap.topicId === null &&
      (roadmap.roleId === "software-engineer" ||
        roadmap.roleId === answers.role)
    );
  if (answers.focus === "role-skills")
    return (
      roadmap.roleId === answers.role &&
      (roadmap.topicId === null || roadmap.rolePage)
    );
  return FOCUS_TOPICS[answers.focus].includes(roadmap.topicId ?? "");
}

function score(roadmap: PathRoadmap, answers: PathAnswers) {
  const role = roadmap.roleId === answers.role;
  const focus = focusMatches(roadmap, answers);
  let value = (role ? 100 : 0) + (focus ? 40 : 0);
  // The roadmap a role page curates comes first among the role's own.
  if (role && roadmap.rolePage) value += 10;
  // A newcomer is better served by a roadmap with a starter track.
  if (answers.experience === "new" && roadmap.starterStepCount > 0) value += 5;
  // An experienced candidate is better served by the deeper roadmap.
  if (answers.experience === "experienced")
    value += Math.min(roadmap.stepCount, 30) / 10;
  const reason: PathReason | null =
    role && focus ? "roleAndFocus" : role ? "role" : focus ? "focus" : null;
  return { value, reason };
}

/**
 * The part of the roadmap for this experience. Hours are always a real sum
 * of recorded step hours: the starter steps' own total, every step's, or
 * every step's minus the starter steps' (null when either is unknown).
 */
function pathScope(roadmap: PathRoadmap, experience: PathExperience) {
  const hasStarter =
    roadmap.origin === "original" &&
    roadmap.starterStepCount > 0 &&
    roadmap.starterStepCount < roadmap.stepCount;
  if (experience === "new" && hasStarter)
    return {
      scope: "starter" as const,
      steps: roadmap.starterStepCount,
      hours: roadmap.starterEffortHours,
      startStep: 1,
    };
  if (experience === "experienced" && hasStarter)
    return {
      scope: "afterStarter" as const,
      steps: roadmap.stepCount - roadmap.starterStepCount,
      hours:
        roadmap.stepEffortHours !== null && roadmap.starterEffortHours !== null
          ? roadmap.stepEffortHours - roadmap.starterEffortHours
          : null,
      startStep: roadmap.starterStepCount + 1,
    };
  return {
    scope: "full" as const,
    steps: roadmap.stepCount,
    hours: roadmap.stepEffortHours,
    startStep: 1,
  };
}

function suggestion(
  roadmap: PathRoadmap,
  answers: PathAnswers,
  reason: PathReason,
): PathSuggestion {
  const { scope, steps, hours, startStep } = pathScope(
    roadmap,
    answers.experience,
  );
  return {
    slug: roadmap.slug,
    title: roadmap.title,
    href: roadmap.href,
    origin: roadmap.origin,
    reason,
    starter: scope === "starter",
    scope,
    startStep,
    steps,
    hours,
    weeks:
      hours !== null && hours > 0
        ? Math.ceil(hours / answers.hoursPerWeek)
        : null,
  };
}

/**
 * One suggested roadmap and up to two alternates. Only roadmaps that match
 * the role or the focus are offered. Returns null for answers that are
 * missing or invalid, or when no roadmap matches; never throws.
 */
export function pickPath(
  answers: Partial<PathAnswers> | null | undefined,
  roadmaps: readonly PathRoadmap[],
): PathPickerResult | null {
  const valid = validAnswers(answers, pathPickerRoles(roadmaps));
  if (!valid) return null;
  const ranked = roadmaps
    .filter((roadmap) => roadmap.stepCount > 0)
    .map((roadmap) => ({ roadmap, ...score(roadmap, valid) }))
    .filter(
      (entry): entry is typeof entry & { reason: PathReason } =>
        entry.reason !== null,
    )
    .sort(
      (a, b) =>
        b.value - a.value ||
        (a.roadmap.slug < b.roadmap.slug
          ? -1
          : a.roadmap.slug > b.roadmap.slug
            ? 1
            : 0),
    );
  const [first, ...rest] = ranked;
  if (!first) return null;
  // Prompt 70 P2-5: the dedicated roadmap for a system design or behavioral
  // focus is a second place to start for every role.
  const dedicated = DEDICATED_FOCUS_TOPIC[valid.focus];
  const focusRoadmap = dedicated
    ? roadmaps
        .filter(
          (roadmap) =>
            roadmap.stepCount > 0 &&
            roadmap.topicId === dedicated &&
            roadmap.slug !== first.roadmap.slug,
        )
        .sort((a, b) =>
          a.origin !== b.origin
            ? a.origin === "original"
              ? -1
              : 1
            : a.slug < b.slug
              ? -1
              : a.slug > b.slug
                ? 1
                : 0,
        )[0]
    : undefined;
  return {
    primary: suggestion(first.roadmap, valid, first.reason),
    alternates: rest
      .filter((entry) => entry.roadmap.slug !== focusRoadmap?.slug)
      .slice(0, PATH_ALTERNATES)
      .map((entry) => suggestion(entry.roadmap, valid, entry.reason)),
    focusPick: focusRoadmap ? suggestion(focusRoadmap, valid, "focus") : null,
    experience: valid.experience,
    focus: valid.focus,
  };
}

/** Focus areas with a dedicated PrepKit roadmap (by its topic). */
const DEDICATED_FOCUS_TOPIC: Record<PathFocus, string | null> = {
  coding: null,
  "system-design": "system-design",
  behavioral: "behavioral",
  "role-skills": null,
};

function validAnswers(
  answers: Partial<PathAnswers> | null | undefined,
  roles: readonly string[],
): PathAnswers | null {
  if (!answers || typeof answers !== "object") return null;
  const { role, experience, hoursPerWeek, focus } = answers;
  if (
    typeof role !== "string" ||
    !roles.includes(role) ||
    !(PATH_EXPERIENCE as readonly unknown[]).includes(experience) ||
    !(PATH_HOURS_PER_WEEK as readonly unknown[]).includes(hoursPerWeek) ||
    !(PATH_FOCUS as readonly unknown[]).includes(focus)
  )
    return null;
  return answers as PathAnswers;
}

export type ParsedPathParams =
  | { state: "empty" }
  | { state: "valid"; answers: PathAnswers }
  /** `values` keeps only the valid answers, to prefill the form again. */
  | {
      state: "invalid";
      invalid: PathPickerField[];
      values: Partial<PathAnswers>;
    };

/**
 * Validates `/roadmaps/start` query parameters. No parameter means the
 * empty form; any missing, repeated or unknown value makes the request
 * invalid, and the bad field names (never their values) are returned.
 */
export function parsePathParams(
  query: Record<string, string | string[] | undefined>,
  roles: readonly string[],
): ParsedPathParams {
  if (PATH_PICKER_FIELDS.every((field) => query[field] === undefined))
    return { state: "empty" };
  const one = (field: PathPickerField) => {
    const raw = query[field];
    return typeof raw === "string" ? raw : undefined;
  };
  const values: Partial<PathAnswers> = {};
  const invalid: PathPickerField[] = [];
  const role = one("role");
  if (role && roles.includes(role)) values.role = role;
  else invalid.push("role");
  const experience = one("experience");
  if ((PATH_EXPERIENCE as readonly string[]).includes(experience ?? ""))
    values.experience = experience as PathExperience;
  else invalid.push("experience");
  const hours = one("hours");
  if (PATH_HOURS_PER_WEEK.map(String).includes(hours ?? ""))
    values.hoursPerWeek = Number(hours) as PathHoursPerWeek;
  else invalid.push("hours");
  const focus = one("focus");
  if ((PATH_FOCUS as readonly string[]).includes(focus ?? ""))
    values.focus = focus as PathFocus;
  else invalid.push("focus");
  return invalid.length
    ? { state: "invalid", invalid, values }
    : { state: "valid", answers: values as PathAnswers };
}
