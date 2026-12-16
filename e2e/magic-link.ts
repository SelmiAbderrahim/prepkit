import { createHash, randomBytes } from "node:crypto";

import type { Sql } from "postgres";

/**
 * The database keeps only the hash of a magic-link token, so a test cannot
 * read the emailed one back. This gives the newest link for an address a
 * token the test knows and returns it. Undefined when no link was requested.
 */
export async function knownMagicLinkToken(
  sql: Sql,
  email: string,
): Promise<string | undefined> {
  const token = randomBytes(24).toString("base64url");
  const stored = createHash("sha256").update(token).digest("base64url");
  const rows = await sql`
    update verifications set identifier = ${stored}
     where id = (
       select id from verifications
        where value like ${`%${email}%`}
        order by created_at desc limit 1
     )
    returning id`;
  return rows.length === 1 ? token : undefined;
}
