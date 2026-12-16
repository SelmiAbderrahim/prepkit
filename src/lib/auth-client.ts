import { magicLinkClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

import { getBaseUrl } from "@/lib/trpc/url";

/**
 * Browser-side better-auth client.
 *
 * Mirrors the server config in `src/server/auth/auth.ts`: email + password
 * plus the `magicLink` plugin. The HTTP surface lives at `/api/auth/*`
 * (see `src/app/api/auth/[...all]/route.ts`), so `baseURL` is the app
 * origin — `window.location.origin` in the browser, falling back to
 * `NEXT_PUBLIC_APP_URL` for any isomorphic call (see `getBaseUrl`).
 *
 * `signIn.magicLink({ email, callbackURL })` posts to the magic-link
 * endpoint; better-auth emails the link and, on click, verifies it at
 * `/api/auth/magic-link/verify`, sets the http-only session cookie, and
 * redirects to `callbackURL`. The session is created entirely by
 * better-auth — there is no custom verify page.
 */
export const authClient = createAuthClient({
  baseURL: getBaseUrl(),
  plugins: [magicLinkClient()],
});

export const { signIn, signOut, signUp, useSession } = authClient;
