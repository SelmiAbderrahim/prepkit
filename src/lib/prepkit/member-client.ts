import { createTRPCClient, httpBatchLink } from "@trpc/client";

import { getBaseUrl } from "@/lib/trpc/url";
import type { AppRouter } from "@/server/trpc/root";

/**
 * Plain tRPC client for the member area's small client leaves (prompt 37).
 * The leaves make one call per user action, so they skip the React Query
 * runtime; the server answers with the same procedures and checks.
 *
 * Every call is a POST (prompt 56, PK55-001). These leaves read private
 * status and preference pages with a bearer token, and
 * account state; as GET query strings those inputs would
 * land in proxy and access logs. None of these responses is cacheable, so
 * POST costs nothing.
 */
let client: ReturnType<typeof createTRPCClient<AppRouter>> | null = null;

export function memberApi() {
  client ??= createTRPCClient<AppRouter>({
    links: [
      httpBatchLink({
        url: `${getBaseUrl()}/api/trpc`,
        methodOverride: "POST",
      }),
    ],
  });
  return client;
}

/** The tRPC error code of a failed call, or `null` for a network failure. */
export function memberErrorCode(error: unknown): string | null {
  const data = (error as { data?: { code?: unknown } } | null)?.data;
  return typeof data?.code === "string" ? data.code : null;
}

/** A fresh idempotency key for one member action. */
export function memberRequestId(): string {
  return globalThis.crypto.randomUUID();
}
