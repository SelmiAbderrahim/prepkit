import "server-only";

import { and, eq, isNull } from "drizzle-orm";

import { db as defaultDb } from "@/server/db/client";
import { memberSuspensions } from "@/server/db/schema";

type Database = typeof defaultDb;

/**
 * Prompt 71 P4.4: PrepKit-owned account suspension. better-auth has no admin
 * ban plugin in this app, so a suspension is a row in
 * `prepkit_member_suspensions` that is active while `lifted_at` is null.
 *
 * Enforcement, in depth:
 *   - better-auth's `session.create.before` hook refuses a new session, so
 *     magic-link and social sign-in both land on the neutral "link failed"
 *     page (see `auth.ts`);
 *   - `getServerSession` and the tRPC context drop the session of a
 *     suspended member, so `getShellViewer` and `protectedProcedure` see an
 *     anonymous caller on the next request.
 *
 * There is no staff screen: an operator suspends an account with a row in
 * that table (see docs/self-hosting.md).
 */

/** Whether the member has an active suspension. A read error fails closed. */
export async function isMemberSuspended(
  userId: string,
  database: Database = defaultDb,
): Promise<boolean> {
  try {
    const [row] = await database
      .select({ id: memberSuspensions.id })
      .from(memberSuspensions)
      .where(
        and(
          eq(memberSuspensions.userId, userId),
          isNull(memberSuspensions.liftedAt),
        ),
      )
      .limit(1);
    return Boolean(row);
  } catch {
    return true;
  }
}

/** A session, or `null` when its member is suspended. */
export async function withoutSuspendedSession<
  T extends { user?: { id?: string | null } | null } | null,
>(session: T, database: Database = defaultDb): Promise<T | null> {
  const userId = session?.user?.id;
  if (!userId) return session;
  return (await isMemberSuspended(userId, database)) ? null : session;
}
