import { FAVORITE_TARGET_TYPES } from "./roadmap-constants";

/**
 * Report or suggest-edit vocabulary (prompt 33). Zod-free so the browser
 * leaf can import it; the strict input schema is `./item-report-input`. A
 * report is moderation input only and never edits the item it names.
 */
export const ITEM_REPORT_TARGETS = FAVORITE_TARGET_TYPES;
export type ItemReportTarget = (typeof ITEM_REPORT_TARGETS)[number];

export const ITEM_REPORT_REASONS = [
  "broken_link",
  "incorrect",
  "attribution",
  "outdated_policy",
  "other",
] as const;
export type ItemReportReason = (typeof ITEM_REPORT_REASONS)[number];

export const ITEM_REPORT_DETAILS_MAX = 1000;

/**
 * Prompt 70 P2-8: "The link is broken" says enough on its own; every other
 * reason needs a few words. The server schema and the form share this rule.
 */
export function reportDetailsRequired(reason: ItemReportReason): boolean {
  return reason !== "broken_link";
}

/** Reasons offered for each item type; policy reports only fit companies. */
export function reportReasonsFor(
  target: ItemReportTarget,
): readonly ItemReportReason[] {
  return target === "company"
    ? ITEM_REPORT_REASONS
    : ITEM_REPORT_REASONS.filter((reason) => reason !== "outdated_policy");
}
