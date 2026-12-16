import "server-only";

import { type E2EEnv, e2eSeedSecret } from "@/lib/e2e";
import { env } from "@/lib/env";
import { defaultLocale } from "@/lib/i18n/config";
import { localeFromHeaders } from "@/lib/i18n/errors";
import { prepkitMagicLinkEmailUrl } from "@/lib/prepkit/account-access";
import { db } from "@/server/db/client";
import { accounts, sessions, users, verifications } from "@/server/db/schema";
import { isMemberSuspended } from "@/server/prepkit/suspensions";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { magicLink } from "better-auth/plugins";

import { sendMagicLinkEmail } from "./magic-link-mailer";
import { socialProviderConfig } from "./social-providers";

/**
 * Email + password exists ONLY to support the test-only session seeder
 * (`src/app/api/test/seed-session`); the product's real login is magic-link.
 * Leaving the `/api/auth/sign-up/email` + `/sign-in/email` endpoints mounted
 * in production is what enabled the pre-account-hijacking takeover: an
 * attacker could pre-register a victim's email (unverified, auto-signed-in)
 * and then receive the victim's guest purchase via the webhook's
 * attach-by-email. So email+password is enabled ONLY when the e2e surface is
 * unlocked — which is CI/test, never a normal production deploy.
 *
 * It runs through `e2eSeedSecret` rather than reading `E2E_SEED_SECRET`
 * itself so password auth and the seed route open and close on exactly the
 * same two conditions (`E2E_ENABLED=true` plus a ≥24-char secret). A secret
 * that leaks into a production environment on its own therefore mounts
 * neither `/api/auth/sign-up/email` nor the seeder.
 */
export function emailPasswordEnabled(e: E2EEnv): boolean {
  return e2eSeedSecret(e) !== null;
}

/**
 * Issue the session cookie with `Secure` whenever the canonical app URL is
 * HTTPS, instead of relying solely on `NODE_ENV`. CI/e2e run `next start`
 * with `NODE_ENV=production` but over `http://localhost`, where a forced
 * `Secure` cookie would never be stored — so we derive it from the URL scheme.
 */
export function secureCookiesForUrl(url: string): boolean {
  return url.startsWith("https://");
}

/** Keep build-time auth initialization safe when env validation is skipped. */
export function authBaseUrlFor(
  betterAuthUrl: string | undefined,
  publicAppUrl: string | undefined,
): string {
  return betterAuthUrl ?? publicAppUrl ?? "http://localhost:3000";
}

/**
 * better-auth initializes while `next build` collects route data. The build
 * deliberately skips runtime env validation, so give that non-serving process
 * an explicit, inert value rather than letting better-auth use its prohibited
 * library default. A real runtime still receives no fallback.
 */
export function authSecretFor(
  secret: string | undefined,
  validationSkipped: boolean,
): string | undefined {
  if (secret) return secret;
  return validationSkipped
    ? "build-placeholder-not-a-real-credential"
    : undefined;
}

/** Distinct origins of the given URLs, for better-auth `trustedOrigins`. */
export function trustedOriginsFor(...urls: (string | undefined)[]): string[] {
  const origins = new Set<string>();
  for (const u of urls) {
    if (!u) continue;
    try {
      origins.add(new URL(u).origin);
    } catch {
      // Ignore an unparseable URL rather than crash auth init.
    }
  }
  return [...origins];
}

const authBaseUrl = authBaseUrlFor(
  env.BETTER_AUTH_URL,
  env.NEXT_PUBLIC_APP_URL,
);

/** Locale-aware delivery callback shared by the configured magic-link plugin. */
export async function sendConfiguredMagicLink(
  input: { email: string; url: string },
  request?: { headers?: Headers },
): Promise<void> {
  const headers = request?.headers;
  const locale = headers ? localeFromHeaders(headers) : defaultLocale;
  await sendMagicLinkEmail({
    email: input.email,
    url: prepkitMagicLinkEmailUrl(input.url),
    locale,
  });
}

/**
 * better-auth setup.
 *
 *   - The `magicLink` plugin is the main sign-in: passwordless, by email.
 *   - Email + password is off unless `emailPasswordEnabled` allows it.
 *   - Sessions are DB-backed (Drizzle adapter) and set as secure
 *     http-only cookies via the framework.
 */
export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: users,
      session: sessions,
      account: accounts,
      verification: verifications,
    },
  }),
  secret: authSecretFor(
    env.BETTER_AUTH_SECRET,
    process.env.SKIP_ENV_VALIDATION === "true",
  ),
  baseURL: authBaseUrl,
  // Restrict cross-origin auth handling to our own origin(s).
  trustedOrigins: trustedOriginsFor(
    env.NEXT_PUBLIC_APP_URL,
    env.BETTER_AUTH_URL,
  ),
  emailAndPassword: { enabled: emailPasswordEnabled(env) },
  // Optional GitHub / Google sign-in, mounted only for providers whose id
  // and secret are both configured. better-auth links a social account to
  // an existing user only when the provider reports the email as verified
  // AND the local account's email is verified (`requireLocalEmailVerified`
  // defaults to true; see better-auth `oauth2/link-account`), so an OAuth
  // sign-in cannot take over an account through an unverified address.
  socialProviders: socialProviderConfig(),
  // PrepKit never calls a provider API with these tokens; keep them
  // encrypted at rest (with BETTER_AUTH_SECRET) rather than in plaintext.
  account: { encryptOAuthTokens: true },
  // Our id columns are uuid with a `gen_random_uuid()` DB default. Tell
  // better-auth NOT to generate its own string ids so the DB default
  // populates them (string ids would not fit a uuid column).
  advanced: {
    database: { generateId: false },
    // Explicit, URL-derived Secure cookies (not just NODE_ENV inference).
    useSecureCookies: secureCookiesForUrl(authBaseUrl),
  },
  // Every public page reads the session after hydration. better-auth's default
  // limit (100 per path and address) resets only after 10 s without a request,
  // so a shared address (office, mobile carrier) runs into 429 and its
  // signed-in members are shown as guests. This read accepts no credential to
  // guess; every sign-in limit stays, and the proxy still limits `/api/auth`.
  rateLimit: { customRules: { "/get-session": false } },
  // Prompt 71 P4.4: a suspended member gets no new session. Returning
  // `false` makes better-auth's magic-link and social callbacks redirect to
  // the sign-in error URL, which shows the neutral "link did not work" page.
  databaseHooks: {
    session: {
      create: {
        before: async (session) =>
          (await isMemberSuspended(String(session.userId))) ? false : undefined,
      },
    },
  },
  plugins: [
    magicLink({
      // 30 minutes: long enough to switch to the inbox without rushing.
      expiresIn: 60 * 30,
      // Required for security, see `storedMagicLinkToken`.
      storeToken: "hashed",
      // better-auth hands us the originating request as the 2nd arg — we
      // recover the user's locale from it (NEXT_LOCALE cookie / referer /
      // Accept-Language) so the sign-in email is delivered in their
      // language. Falls back to the default when no request is available.
      // PrepKit sign-ins land on a scanner-safe interstitial; any other link is
      // returned unchanged.
      sendMagicLink: sendConfiguredMagicLink,
    }),
  ],
});
