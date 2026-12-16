import "server-only";

import type { Locale } from "@/lib/i18n/config";
import { localeFromHeaders, translateError } from "@/lib/i18n/errors";
import type { ErrorKey } from "@/lib/i18n/errors";
import { clientIpFromHeaders } from "@/lib/rate-limit";
import { auth } from "@/server/auth/auth";
import { getServerSession } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { withoutSuspendedSession } from "@/server/prepkit/suspensions";
import type { FetchCreateContextFnOptions } from "@trpc/server/adapters/fetch";
import { headers as nextHeaders } from "next/headers";

export type Session = Awaited<ReturnType<typeof auth.api.getSession>>;

export async function createContext(opts?: FetchCreateContextFnOptions) {
  /**
   * Resolve the incoming request headers. The HTTP adapter (`/api/trpc`)
   * hands them in via `opts`; the React Server Component caller
   * (`createTRPCApi`) passes no opts, so we read the ambient request headers
   * via `next/headers`. Without this the RSC caller had no session, so every
   * `protectedProcedure` invoked from a Server Component threw UNAUTHORIZED.
   */
  const reqHeaders = opts ? opts.req.headers : await nextHeaders();

  // Prompt 70 P1-3: a Server Component render shares one session read
  // (`getServerSession` is `cache()`d per request) with the shells and
  // pages that read it directly; the HTTP adapter resolves its own.
  // Prompt 71 P4.4: a suspended member is an anonymous caller, so
  // `protectedProcedure` and every role procedure refuse them.
  const session = opts
    ? await withoutSuspendedSession(
        await auth.api.getSession({ headers: reqHeaders }),
      )
    : await getServerSession();

  const locale = localeFromHeaders(reqHeaders);

  /** Translate a backend error key into the request locale. */
  const t = (key: ErrorKey) => translateError(key, locale as Locale);

  /**
   * The caller's IP, parsed from the standard forwarding headers. Used
   * by the per-IP rate limiter. `null` if no IP header is present —
   * callers must treat that as "skip IP-scoped check".
   */
  const ip = clientIpFromHeaders(reqHeaders);

  return { db, session, locale, t, ip };
}

export type Context = Awaited<ReturnType<typeof createContext>>;
