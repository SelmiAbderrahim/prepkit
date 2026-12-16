import { db } from "@/server/db/client";
import { backfillRubricScores } from "@/server/prepkit/rubric-scores";

// Prompt 67 (F0.10): rubric history for reports accepted before it existed.
// Reports only, unless `--apply` is given. Prints counts, never content.
try {
  const result = await backfillRubricScores(db, {
    dryRun: !process.argv.includes("--apply"),
  });
  process.stdout.write(`${JSON.stringify(result)}\n`);
  process.exit(0);
} catch {
  console.error("rubric_backfill_failed");
  process.exit(1);
}
