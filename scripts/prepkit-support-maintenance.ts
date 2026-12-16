import { env } from "@/lib/env";
import { db } from "@/server/db/client";
import { validateSupportJobEnv } from "@/server/prepkit/support/job-env";
import { runSupportMaintenance } from "@/server/prepkit/support/maintenance";
validateSupportJobEnv(env);
try {
  process.stdout.write(
    `${JSON.stringify(await runSupportMaintenance(db, { limit: 100 }))}\n`,
  );
  process.exit(0);
} catch {
  console.error("support_maintenance_failed");
  process.exit(1);
}
