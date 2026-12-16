import { notificationsSendOn } from "@/lib/prepkit/features";
import { db } from "@/server/db/client";
import { policiesDueForReview } from "@/server/prepkit/company-changes";
import { NOTIFICATION_SOURCES } from "@/server/prepkit/notification-sources";
import { runNotifications } from "@/server/prepkit/notifications";

// Prompt 67 (F0.14): due reminders, policy alerts, digests and lifecycle
// email. It reports what it would send unless PREPKIT_NOTIFICATIONS_SEND is
// "true" and `--dry-run` is absent. Prints counts only.
try {
  const run = await runNotifications(db, NOTIFICATION_SOURCES, {
    send: notificationsSendOn() && !process.argv.includes("--dry-run"),
  });
  // Prompt 70 P3-10: the reviewer reminder rides along as a count; no new
  // outbound email.
  const policiesDue = await policiesDueForReview(db).catch(() => null);
  process.stdout.write(`${JSON.stringify({ ...run, policiesDue })}\n`);
  process.exit(run.failed > 0 ? 1 : 0);
} catch {
  console.error("notification_job_failed");
  process.exit(1);
}
