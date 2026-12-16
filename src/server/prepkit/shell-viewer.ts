import "server-only";

import { eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { cache } from "react";

import { type Locale, isLocale } from "@/lib/i18n/config";
import { PREPKIT_PATH_HEADER } from "@/lib/prepkit/request-path";
import { getServerSession } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { memberPreferences } from "@/server/db/schema";

/**
 * Who is looking at a PrepKit shell, resolved on the server for every
 * request (prompt 29). Any failure resolves to the least privilege: a
 * session read error is anonymous. A suspended member has no session
 * (`withoutSuspendedSession`), so they are anonymous here too.
 */
export type ShellViewer =
  | { status: "anonymous"; expired: boolean }
  | {
      status: "member";
      userId: string;
      email: string;
      name: string;
      /**
       * Prompt 62 P1-1: the profile's preferred locale, first in the locale
       * order. `null` (or absent) means no preference.
       */
      preferredLocale?: Locale | null;
    };

const SESSION_COOKIE = /^(?:__Secure-)?better-auth\.session_token$/;

/** A session cookie without a valid session means the session expired. */
export function hasSessionCookie(names: readonly string[]): boolean {
  return names.some((name) => SESSION_COOKIE.test(name));
}

export const getShellViewer = cache(async (): Promise<ShellViewer> => {
  let session: Awaited<ReturnType<typeof getServerSession>> = null;
  try {
    session = await getServerSession();
  } catch {
    session = null;
  }
  if (!session?.user?.id) {
    let expired = false;
    try {
      const jar = await cookies();
      expired = hasSessionCookie(jar.getAll().map((cookie) => cookie.name));
    } catch {
      expired = false;
    }
    return { status: "anonymous", expired };
  }
  return {
    status: "member",
    userId: session.user.id,
    email: session.user.email ?? "",
    name: session.user.name ?? "",
    preferredLocale: await readPreferredLocale(session.user.id),
  };
});

/** The profile locale; a read failure is "no preference", never an error. */
async function readPreferredLocale(userId: string): Promise<Locale | null> {
  try {
    const [row] = await db
      .select({ locale: memberPreferences.locale })
      .from(memberPreferences)
      .where(eq(memberPreferences.userId, userId))
      .limit(1);
    return row?.locale && isLocale(row.locale) ? row.locale : null;
  } catch {
    return null;
  }
}

/** The locale-prefixed path and query forwarded by the middleware. */
export async function currentRequestPath(): Promise<string | null> {
  try {
    return (await headers()).get(PREPKIT_PATH_HEADER);
  } catch {
    return null;
  }
}
