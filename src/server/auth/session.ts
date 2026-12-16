import "server-only";

import { auth } from "@/server/auth/auth";
import { withoutSuspendedSession } from "@/server/prepkit/suspensions";
import { headers } from "next/headers";
import { cache } from "react";

/**
 * Server-Component-friendly session reader.
 *
 * Wraps the same `auth.api.getSession` call the tRPC context uses, but reads
 * the request headers via `next/headers` so any async Server Component (the
 * site header, the dashboard shell) can check auth state without a tRPC
 * round-trip. `cache()` dedupes the lookup across a single render pass.
 */
export const getServerSession = cache(async () =>
  // Prompt 71 P4.4: a suspended member's session is treated as absent.
  withoutSuspendedSession(
    await auth.api.getSession({ headers: await headers() }),
  ),
);

export type ServerSession = Awaited<ReturnType<typeof getServerSession>>;
