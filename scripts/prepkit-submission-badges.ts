import { db } from "@/server/db/client";
import { runDueBadgeChecks } from "@/server/prepkit/submission-badges";

const result = await runDueBadgeChecks(db);
process.stdout.write(
  `${JSON.stringify({ checked: result.length, results: result })}\n`,
);
// The database pool keeps the event loop alive; a scheduled run that does not
// exit sits until the workflow timeout and is reported as a failure.
process.exit(0);
