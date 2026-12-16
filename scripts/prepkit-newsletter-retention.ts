import { db } from "@/server/db/client";
import { purgeExpiredNewsletterRequests } from "@/server/prepkit/newsletter";

// Deletes unconfirmed newsletter sign-ups older than seven days. Prints a
// count only; no rows or addresses.
const purged = await purgeExpiredNewsletterRequests(db, new Date());
process.stdout.write(
  `${JSON.stringify({ purgedPendingSubscribers: purged })}\n`,
);
process.exit(0);
