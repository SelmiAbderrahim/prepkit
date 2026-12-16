import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

import { missingOperatorEnv } from "@/lib/prepkit/operator-fields";

/** The subset of `process.env` this module reads. */
type EnvSource = Record<string, string | undefined>;

/**
 * True when secrets are not expected to be present yet: `next build` on a
 * fresh checkout (the `build` script sets `SKIP_ENV_VALIDATION`), the vitest
 * process, and CI jobs that run without a database.
 *
 * Shared by `createEnv`'s `skipValidation` and by `assertProductionEnv` so the
 * two can never disagree about whether this process is a real deploy.
 */
function isEnvValidationSkipped(source: EnvSource): boolean {
  return (
    source.SKIP_ENV_VALIDATION === "true" ||
    (!!source.CI && !source.DATABASE_URL)
  );
}

export const env = createEnv({
  server: {
    PREPKIT_INDEXNOW_KEY: z
      .string()
      .regex(/^[A-Za-z0-9-]{8,128}$/)
      .optional(),
    PREPKIT_GOOGLE_SITE_VERIFICATION: z.string().min(1).max(256).optional(),
    PREPKIT_BING_SITE_VERIFICATION: z.string().min(1).max(256).optional(),
    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url().optional(),
    BETTER_AUTH_SECRET: z.string().min(16),
    BETTER_AUTH_URL: z.string().url().optional(),
    /**
     * Reserved for application-layer encryption of personal data. No current
     * code reads it, but `docker/compose/docker-compose.prod.yml` passes it,
     * so a value that is set must still be a valid 32-byte key.
     */
    PII_ENCRYPTION_KEY: z
      .string()
      .refine(
        (v) => /^[0-9a-fA-F]{64}$/.test(v) || /^[A-Za-z0-9+/]{43}=$/.test(v),
        "PII_ENCRYPTION_KEY must be 32 bytes encoded as hex (64 chars) or base64 (44 chars)",
      )
      .optional(),
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    /**
     * Marks the real public deployment. `NODE_ENV` alone cannot: preview and
     * test runtimes are production builds too. Only
     * `docker/compose/docker-compose.prod.yml` sets `production`; there
     * `assertProductionEnv` refuses to boot without the operator facts.
     */
    PREPKIT_DEPLOY_TARGET: z.enum(["production", "preview"]).optional(),
    /**
     * Bypass app-level rate limits (dev/test). Edge limits in nginx
     * still apply. Ignored entirely when `NODE_ENV === "production"` —
     * see `check()` in `src/lib/rate-limit.ts` — so a stray prod env var
     * cannot switch off every app rate limit. `assertProductionEnv` below
     * goes further and refuses to boot, so the operator finds out at deploy
     * time instead of believing the limiter is off when it is not.
     */
    RATE_LIMIT_DISABLED: z.enum(["true", "false"]).optional(),
    /**
     * How many reverse-proxy hops we *control* sit between the public
     * internet and this app. The rate limiter derives the client IP by
     * skipping exactly this many right-hand `X-Forwarded-For` entries
     * (`clientIpFromHeaders` in `src/lib/rate-limit.ts`), so the value MUST
     * match the real deployment topology:
     *
     *   0 — app is directly internet-facing. No forwarding header is
     *       trustworthy, so per-IP limits no-op (fail closed, not spoofable).
     *   1 — the repo's own edge (`docker/nginx/nginx.conf`) and nothing else.
     *       This is the default.
     *   2+ — one extra hop per additional proxy that APPENDS to XFF
     *       (CDN, cloud load balancer) in front of that nginx.
     *
     * Over-counting drops real client IPs; under-counting lets a caller
     * pick their own rate-limit bucket. Change it only with the topology.
     */
    TRUSTED_PROXY_HOPS: z.coerce
      .number()
      .int()
      .min(0)
      .max(8)
      .optional()
      .default(1),
    /**
     * Optional bot defense. Both must be set to enable verification on
     * routes that opt in (e.g. preview-heavy abuse). When unset, the
     * `verifyBotToken` helper resolves `{ ok: true, skipped: true }`.
     */
    BOT_DEFENSE_PROVIDER: z.enum(["turnstile", "hcaptcha"]).optional(),
    BOT_DEFENSE_SECRET: z.string().min(8).optional(),
    /**
     * Resend transactional-email credentials. The API key is server-only
     * and reaches the wire only as a Bearer header — never logged. When
     * unset, `src/server/email/*` falls back to an in-memory transport
     * so dev/test work without a Resend account.
     *
     * `RESEND_FROM_EMAIL` must be an address on a verified domain
     * (DKIM/SPF/DMARC aligned per the resend-email-expert agent rules);
     * `RESEND_FROM_NAME` is the display name shown in inboxes.
     */
    RESEND_API_KEY: z.string().min(8).optional(),
    SUPPORT_FROM_EMAIL: z
      .string()
      .regex(/^[^\r\n]+<[^<>\s]+@[^<>\s]+>$/)
      .default("PrepKit Support <support@prepkit.dev>"),
    SUPPORT_INBOX_EMAIL: z.string().email().default("support@prepkit.dev"),
    RESEND_WEBHOOK_SECRET: z.string().min(16).optional(),
    APP_URL: z.string().url().optional(),
    SUPPORT_INBOUND_ENABLED: z.enum(["true", "false"]).default("false"),
    RESEND_FROM_EMAIL: z.string().email().optional(),
    RESEND_FROM_NAME: z.string().min(1).optional(),
    /**
     * Master switch for the whole test-only e2e surface: the seed route,
     * `E2E_SEED_SECRET`, and email+password auth. Defaults OFF and takes the
     * literal `"true"` — see `src/lib/e2e.ts`.
     *
     * It is read at BUILD time as well as at runtime: `next.config.mjs`
     * adds `e2e.ts` to `pageExtensions` only when it is set, so a build
     * without it leaves `src/app/api/test/seed-session/route.e2e.ts` out of
     * the standalone image entirely. Production must never set it.
     */
    E2E_ENABLED: z.enum(["true", "false"]).optional(),
    /**
     * Shared secret that enables `POST /api/test/seed-session`, the
     * test-only route that mints a real better-auth session for the
     * Playwright dashboard spec. Declared here for documentation and
     * length validation; the route itself reads `process.env` directly
     * so it stays importable from the jsdom unit environment.
     *
     * Inert on its own — `E2E_ENABLED` must also be `"true"`, which is what
     * keeps this leaking into a production environment from re-opening the
     * route. Production must never set either.
     */
    E2E_SEED_SECRET: z.string().min(24).optional(),
    /**
     * PrepKit shell footer (prompt 29). The public AGPL-3.0 source
     * repository URL and the support mailbox. Both are operator facts; when
     * unset the footer omits the link instead of guessing one.
     */
    PREPKIT_SOURCE_REPOSITORY_URL: z
      .string()
      .url()
      .refine((value) => value.startsWith("https://"), "https: URL")
      .optional(),
    PREPKIT_SUPPORT_EMAIL: z.string().email().optional(),
    /**
     * Optional social sign-in next to the magic link. A provider is offered
     * only when BOTH its client id and secret are set; otherwise its button
     * never renders and better-auth mounts no callback for it. Callback
     * URLs: `${BETTER_AUTH_URL}/api/auth/callback/github` and `/google`.
     */
    GITHUB_CLIENT_ID: z.string().min(1).optional(),
    GITHUB_CLIENT_SECRET: z.string().min(1).optional(),
    GOOGLE_CLIENT_ID: z.string().min(1).optional(),
    GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
    // Operator-supplied facts (src/lib/prepkit/operator.ts). Public pages omit
    // an absent value; the production deploy refuses to start without it.
    PREPKIT_LEGAL_ENTITY: z.string().min(1).max(300).optional(),
    // Prompt 71 P2.1: legal-notice facts. The legal form is rendered
    // verbatim (`lang="fr"` for the owner's French form), the country is an
    // ISO 3166-1 alpha-2 code rendered with `Intl.DisplayNames`, and the
    // share capital is an integer count of minor units of an ISO 4217 code.
    PREPKIT_LEGAL_FORM: z.string().min(1).max(200).optional(),
    PREPKIT_LEGAL_REGISTRATION: z.string().min(1).max(200).optional(),
    PREPKIT_LEGAL_COUNTRY: z
      .string()
      .regex(/^[A-Z]{2}$/, "ISO 3166-1 alpha-2 country code")
      .optional(),
    PREPKIT_LEGAL_SHARE_CAPITAL: z
      .string()
      .regex(/^\d{1,15}$/, "integer minor units")
      .optional(),
    PREPKIT_LEGAL_SHARE_CAPITAL_CURRENCY: z
      .string()
      .regex(/^[A-Z]{3}$/, "ISO 4217 currency code")
      .optional(),
    PREPKIT_LEGAL_ADDRESS: z.string().min(1).max(1000).optional(),
    PREPKIT_PRIVACY_EMAIL: z.string().email().optional(),
    PREPKIT_SECURITY_EMAIL: z.string().email().optional(),
    PREPKIT_GOVERNING_LAW: z.string().min(1).max(300).optional(),
    PREPKIT_DMCA_AGENT_URL: z
      .string()
      .url()
      .refine((value) => value.startsWith("https://"), "https: URL")
      .optional(),
    PREPKIT_HOSTING_PROVIDER: z.string().min(1).max(200).optional(),
    PREPKIT_HOSTING_REGION: z.string().min(1).max(200).optional(),
    /**
     * Prompt 41: HMAC key for signed newsletter confirmation, preference,
     * and unsubscribe links. When unset, a key is derived from
     * `BETTER_AUTH_SECRET`. Rotating it invalidates outstanding links.
     */
    PREPKIT_NEWSLETTER_SECRET: z.string().min(32).optional(),
    /**
     * Prompt 67 feature switches (`src/lib/prepkit/features.ts`). Each one
     * is off unless it is the literal `"true"`. A switched-off feature has
     * no entry point, and its procedures answer NOT_FOUND. Statically rendered public pages read the switch when
     * they are built or revalidated.
     */
    PREPKIT_FEATURE_TARGETED_PREP: z.enum(["true", "false"]).default("false"),
    PREPKIT_FEATURE_WEAKNESS_LOOP: z.enum(["true", "false"]).default("false"),
    PREPKIT_FEATURE_CHANGE_ALERTS: z.enum(["true", "false"]).default("false"),
    PREPKIT_FEATURE_AI_ROUNDS: z.enum(["true", "false"]).default("false"),
    /**
     * Lets the notification job send real reminder, alert and digest email.
     * Off by default: the job then only reports what it would send.
     */
    PREPKIT_NOTIFICATIONS_SEND: z.enum(["true", "false"]).default("false"),
  },
  client: {
    NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  },
  runtimeEnv: {
    PREPKIT_INDEXNOW_KEY: process.env.PREPKIT_INDEXNOW_KEY,
    PREPKIT_GOOGLE_SITE_VERIFICATION:
      process.env.PREPKIT_GOOGLE_SITE_VERIFICATION,
    PREPKIT_BING_SITE_VERIFICATION: process.env.PREPKIT_BING_SITE_VERIFICATION,
    DATABASE_URL: process.env.DATABASE_URL,
    REDIS_URL: process.env.REDIS_URL,
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
    PII_ENCRYPTION_KEY: process.env.PII_ENCRYPTION_KEY,
    NODE_ENV: process.env.NODE_ENV,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    PREPKIT_DEPLOY_TARGET: process.env.PREPKIT_DEPLOY_TARGET,
    RATE_LIMIT_DISABLED: process.env.RATE_LIMIT_DISABLED,
    TRUSTED_PROXY_HOPS: process.env.TRUSTED_PROXY_HOPS,
    BOT_DEFENSE_PROVIDER: process.env.BOT_DEFENSE_PROVIDER,
    BOT_DEFENSE_SECRET: process.env.BOT_DEFENSE_SECRET,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    SUPPORT_FROM_EMAIL: process.env.SUPPORT_FROM_EMAIL,
    SUPPORT_INBOX_EMAIL: process.env.SUPPORT_INBOX_EMAIL,
    RESEND_WEBHOOK_SECRET: process.env.RESEND_WEBHOOK_SECRET,
    APP_URL: process.env.APP_URL,
    SUPPORT_INBOUND_ENABLED: process.env.SUPPORT_INBOUND_ENABLED,
    RESEND_FROM_EMAIL: process.env.RESEND_FROM_EMAIL,
    RESEND_FROM_NAME: process.env.RESEND_FROM_NAME,
    E2E_ENABLED: process.env.E2E_ENABLED,
    E2E_SEED_SECRET: process.env.E2E_SEED_SECRET,
    PREPKIT_SOURCE_REPOSITORY_URL: process.env.PREPKIT_SOURCE_REPOSITORY_URL,
    PREPKIT_SUPPORT_EMAIL: process.env.PREPKIT_SUPPORT_EMAIL,
    GITHUB_CLIENT_ID: process.env.GITHUB_CLIENT_ID,
    GITHUB_CLIENT_SECRET: process.env.GITHUB_CLIENT_SECRET,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    PREPKIT_LEGAL_ENTITY: process.env.PREPKIT_LEGAL_ENTITY,
    PREPKIT_LEGAL_FORM: process.env.PREPKIT_LEGAL_FORM,
    PREPKIT_LEGAL_REGISTRATION: process.env.PREPKIT_LEGAL_REGISTRATION,
    PREPKIT_LEGAL_COUNTRY: process.env.PREPKIT_LEGAL_COUNTRY,
    PREPKIT_LEGAL_SHARE_CAPITAL: process.env.PREPKIT_LEGAL_SHARE_CAPITAL,
    PREPKIT_LEGAL_SHARE_CAPITAL_CURRENCY:
      process.env.PREPKIT_LEGAL_SHARE_CAPITAL_CURRENCY,
    PREPKIT_LEGAL_ADDRESS: process.env.PREPKIT_LEGAL_ADDRESS,
    PREPKIT_PRIVACY_EMAIL: process.env.PREPKIT_PRIVACY_EMAIL,
    PREPKIT_SECURITY_EMAIL: process.env.PREPKIT_SECURITY_EMAIL,
    PREPKIT_GOVERNING_LAW: process.env.PREPKIT_GOVERNING_LAW,
    PREPKIT_DMCA_AGENT_URL: process.env.PREPKIT_DMCA_AGENT_URL,
    PREPKIT_HOSTING_PROVIDER: process.env.PREPKIT_HOSTING_PROVIDER,
    PREPKIT_HOSTING_REGION: process.env.PREPKIT_HOSTING_REGION,
    PREPKIT_NEWSLETTER_SECRET: process.env.PREPKIT_NEWSLETTER_SECRET,
    PREPKIT_FEATURE_TARGETED_PREP: process.env.PREPKIT_FEATURE_TARGETED_PREP,
    PREPKIT_FEATURE_WEAKNESS_LOOP: process.env.PREPKIT_FEATURE_WEAKNESS_LOOP,
    PREPKIT_FEATURE_CHANGE_ALERTS: process.env.PREPKIT_FEATURE_CHANGE_ALERTS,
    PREPKIT_FEATURE_AI_ROUNDS: process.env.PREPKIT_FEATURE_AI_ROUNDS,
    PREPKIT_NOTIFICATIONS_SEND: process.env.PREPKIT_NOTIFICATIONS_SEND,
  },
  /**
   * Treat empty-string env values as undefined. Compose forwards unset
   * optional vars (e.g. RESEND_*) as "", which would otherwise fail
   * `.min(8)` / `.url()`; this lets `.optional()`/`.default()` apply.
   */
  emptyStringAsUndefined: true,
  /**
   * Skip validation when the server-only env vars aren't present yet (e.g.
   * `next build` on a fresh checkout with no .env, or CI without secrets).
   * The app validates at runtime once real values are supplied.
   */
  skipValidation: isEnvValidationSkipped(process.env),
});

/**
 * Secrets a PRODUCTION deploy MUST supply.
 *
 * Every one of these is `.optional()` in the schema above, because dev, CI,
 * and `next build` legitimately run without them. That optionality used to
 * extend to production, where a missing value degraded silently: one without
 * `RESEND_API_KEY` dropped magic-link sign-ins into an in-memory transport,
 * at request time, hours after the deploy looked healthy.
 *
 * The list is deliberately security- and auth-critical only:
 *   - `RESEND_*`            — magic link is the default login method (social
 *                             sign-in is optional), so the mail transport
 *                             is part of the auth path.
 *
 * `REDIS_URL` is not listed — it affects availability, not a control. `E2E_ENABLED` / `E2E_SEED_SECRET`
 * (which production must never set) are guarded separately with the test
 * route itself — see `src/lib/e2e.ts`.
 */
export const PRODUCTION_REQUIRED_ENV = [
  "RESEND_API_KEY",
  "RESEND_FROM_EMAIL",
] as const;

/**
 * Problems that only apply to the real public deployment
 * (`PREPKIT_DEPLOY_TARGET=production`): every operator fact the legal pages
 * render must be supplied.
 */
export function productionDeployProblems(source: EnvSource): string[] {
  const missing = missingOperatorEnv(source);
  return missing.length > 0
    ? [`missing operator legal facts: ${missing.join(", ")}`]
    : [];
}

/**
 * Fail the boot of a production deploy that is missing a security-critical
 * secret, or that tries to switch app rate limits off.
 *
 * Runs at import time (bottom of this module) and again from
 * `src/instrumentation.ts` so the message lands in the container log before
 * the first request rather than as a 500 in the middle of a sign-in.
 *
 * `isServer` is a parameter rather than an inlined `typeof window` check so
 * the jsdom-based unit suite can exercise the real branches; the module-level
 * call below leaves it at its default.
 */
export function assertProductionEnv(
  source: EnvSource,
  isServer: boolean = typeof window === "undefined",
): void {
  // A client bundle sees `NODE_ENV=production` but none of the secrets —
  // running this check there would throw in the browser on every page.
  if (!isServer) return;
  if (isEnvValidationSkipped(source)) return;
  if (source.NODE_ENV !== "production") return;

  const problems: string[] = [];
  const missing = PRODUCTION_REQUIRED_ENV.filter((key) => !source[key]?.trim());
  if (missing.length > 0) {
    problems.push(`missing required secrets: ${missing.join(", ")}`);
  }
  // Agrees with `check()` in `src/lib/rate-limit.ts`, which ignores the flag
  // in production. Refusing to boot turns a silently-ignored setting into an
  // obvious misconfiguration instead of a false sense of a disabled limiter.
  if (source.RATE_LIMIT_DISABLED === "true") {
    problems.push('RATE_LIMIT_DISABLED must not be "true" in production');
  }
  if (source.PREPKIT_DEPLOY_TARGET === "production") {
    problems.push(...productionDeployProblems(source));
  }
  if (problems.length === 0) return;

  throw new Error(
    `Invalid production environment:\n  - ${problems.join(
      "\n  - ",
    )}\nSet the values (see .env.example) or run with NODE_ENV != production.`,
  );
}

assertProductionEnv(process.env);

// Support URLs share the canonical host; receiving must fail closed at boot.
if (!isEnvValidationSkipped(process.env)) {
  if (
    env.APP_URL &&
    new URL(env.APP_URL).origin !== new URL(env.NEXT_PUBLIC_APP_URL).origin
  )
    throw new Error("APP_URL must match NEXT_PUBLIC_APP_URL");
  if (
    env.SUPPORT_INBOUND_ENABLED === "true" &&
    (!env.RESEND_WEBHOOK_SECRET ||
      !env.RESEND_API_KEY ||
      !env.SUPPORT_INBOX_EMAIL ||
      !env.SUPPORT_FROM_EMAIL)
  )
    throw new Error(
      "Support receiving requires its Resend credentials and addresses",
    );
}
