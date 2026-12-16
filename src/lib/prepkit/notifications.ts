/**
 * Notification vocabulary (prompt 67): what a member can opt in to, and the
 * unsubscribe scope each email category belongs to. Pure data, browser-safe.
 */
export const NOTIFICATION_CATEGORIES = [
  "drill_reminder",
  "policy_alert",
  "policy_digest",
  "lifecycle",
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const DRILL_REMINDER_SETTINGS = [
  "off",
  "daily",
  "three_weekly",
] as const;
export type DrillReminderSetting = (typeof DRILL_REMINDER_SETTINGS)[number];

/** One setting per member for every saved company. */
export const POLICY_ALERT_SETTINGS = ["off", "each", "weekly"] as const;
export type PolicyAlertSetting = (typeof POLICY_ALERT_SETTINGS)[number];

/** The preference a one-click unsubscribe link turns off. */
export const UNSUBSCRIBE_SCOPES = [
  "drill_reminders",
  "policy_alerts",
  "lifecycle",
] as const;
export type UnsubscribeScope = (typeof UNSUBSCRIBE_SCOPES)[number];

export function unsubscribeScopeFor(
  category: NotificationCategory,
): UnsubscribeScope {
  if (category === "drill_reminder") return "drill_reminders";
  return category === "lifecycle" ? "lifecycle" : "policy_alerts";
}

export type NotificationPreferences = {
  drillReminders: DrillReminderSetting;
  policyAlerts: PolicyAlertSetting;
  lifecycleEmails: boolean;
  drillDailyCap: number;
};
