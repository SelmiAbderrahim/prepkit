import "server-only";

import { eq } from "drizzle-orm";

import {
  type MagicLinkTokenState,
  isMagicLinkTokenShape,
  magicLinkStateFor,
} from "@/lib/prepkit/account-access";
import { storedMagicLinkToken } from "@/server/auth/magic-link-token";
import { db as defaultDb } from "@/server/db/client";
import { verifications } from "@/server/db/schema";

/**
 * Read-only lookup behind the verify interstitial. It never consumes the
 * token and never returns the stored email, so the page cannot enumerate
 * accounts. The stored identifier is the hash of the token. A malformed token skips the database entirely;
 * a database error is reported as `unavailable` so the page can offer a
 * retry instead of a wrong verdict.
 */
export async function readMagicLinkTokenState(
  token: unknown,
  options: { db?: typeof defaultDb; now?: Date } = {},
): Promise<MagicLinkTokenState | "unavailable"> {
  if (!isMagicLinkTokenShape(token)) return "missing";
  try {
    const [row] = await (options.db ?? defaultDb)
      .select({ expiresAt: verifications.expiresAt })
      .from(verifications)
      .where(eq(verifications.identifier, storedMagicLinkToken(token)))
      .limit(1);
    return magicLinkStateFor(row, options.now ?? new Date());
  } catch {
    return "unavailable";
  }
}
