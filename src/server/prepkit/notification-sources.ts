import "server-only";

import { policyAlertSource, policyDigestSource } from "./company-changes";
import { drillReminderSource } from "./drill-reminders";
import { firstReportSource } from "./lifecycle-emails";
import type { NotificationSource } from "./notifications";

/** What the notification job delivers. Each feature adds its source. */
export const NOTIFICATION_SOURCES: readonly NotificationSource[] = [
  drillReminderSource,
  policyAlertSource,
  policyDigestSource,
  firstReportSource,
];
