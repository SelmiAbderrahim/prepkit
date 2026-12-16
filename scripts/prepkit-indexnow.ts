import { submitIndexNowChanges } from "../src/server/prepkit/indexnow";
try {
  const result = await submitIndexNowChanges();
  console.log(JSON.stringify(result));
  process.exit(result.state === "retry" ? 1 : 0);
} catch {
  console.error("IndexNow reconciliation failed; pending work is retained.");
  process.exit(1);
}
