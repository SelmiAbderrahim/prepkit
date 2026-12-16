import "server-only";

import { createHash } from "node:crypto";

/**
 * The stored form of a magic-link token. better-auth writes this value to
 * `verifications.identifier` when the plugin runs with `storeToken: "hashed"`:
 * unpadded base64url of the SHA-256 digest. The emailed link carries the plain
 * token, so a value read from the database can never sign anyone in.
 *
 * Hashing also keeps magic-link tokens apart from OAuth state values, which
 * share the table and reach the browser (GHSA-965c-763c-88jm). Leave
 * `verification.storeIdentifier` unset: hashing both would undo that.
 */
export function storedMagicLinkToken(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}
