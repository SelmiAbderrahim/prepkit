/**
 * Prompt 67 feature switches. One registry, read on the server only.
 *
 * Every switch is off unless its variable is the literal `"true"` (validated
 * in `src/lib/env.ts`). The value is read from `process.env` on each call, as
 * the email pipeline does, so a runtime change needs a restart and not a
 * rebuild; statically rendered public pages pick it up when they revalidate.
 * A browser bundle has none of these variables and would see every feature
 * as off, so client leaves receive the resolved flags as props or through
 * `members.access`.
 */
export const FEATURE_ENV = {
  targetedPrep: "PREPKIT_FEATURE_TARGETED_PREP",
  weaknessLoop: "PREPKIT_FEATURE_WEAKNESS_LOOP",
  changeAlerts: "PREPKIT_FEATURE_CHANGE_ALERTS",
  aiRounds: "PREPKIT_FEATURE_AI_ROUNDS",
} as const;
export type PrepkitFeature = keyof typeof FEATURE_ENV;
export const PREPKIT_FEATURES = Object.keys(FEATURE_ENV) as PrepkitFeature[];
export type FeatureFlags = Record<PrepkitFeature, boolean>;

type Source = Record<string, string | undefined>;

export function isFeatureOn(
  feature: PrepkitFeature,
  source: Source = process.env,
): boolean {
  return source[FEATURE_ENV[feature]] === "true";
}

export function featureFlags(source: Source = process.env): FeatureFlags {
  return Object.fromEntries(
    PREPKIT_FEATURES.map((feature) => [feature, isFeatureOn(feature, source)]),
  ) as FeatureFlags;
}

/** Real notification email. Off means the job only reports (dry run). */
export function notificationsSendOn(source: Source = process.env): boolean {
  return source.PREPKIT_NOTIFICATIONS_SEND === "true";
}
