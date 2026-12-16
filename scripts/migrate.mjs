import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required to run Drizzle migrations");
}

const client = postgres(databaseUrl, { max: 1 });

try {
  await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
  // The unused tables from before PrepKit and the PrepKit tables must never be
  // linked by a foreign key or a view. Recheck after every migration run,
  // so a later migration cannot quietly introduce a link.
  const violations =
    await client`select kind, detail from prepkit_legacy_isolation_violations()`;
  if (violations.length > 0) {
    for (const row of violations) {
      console.error(`legacy isolation violation: ${row.kind} ${row.detail}`);
    }
    process.exitCode = 1;
  } else {
    console.log("Migrations applied successfully.");
  }
} finally {
  await client.end();
}
