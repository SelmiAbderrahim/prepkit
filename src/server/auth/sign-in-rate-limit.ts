import "server-only";

import { createHash } from "node:crypto";

import { localeFromHeaders, translateError } from "@/lib/i18n/errors";
import { clientIpFromHeaders } from "@/lib/rate-limit";
import { checkPrepkitRateLimit } from "@/server/prepkit/rate-limits";

/**
 * Rate-limit better-auth's magic-link sign-in endpoint before it runs.
 *
 * Two independent budgets apply: one per trusted client IP and one per
 * SHA-256 hash of the normalized email. The email budget counts requests,
 * not accounts, so a registered and an unknown address behave the same, and
 * better-auth answers both with the same success body. Neither path reveals
 * whether an account exists.
 */

const SIGN_IN_PATH = /\/sign-in\/magic-link\/?$/;

async function emailSubject(req: Request): Promise<string | null> {
  try {
    const body: unknown = await req.clone().json();
    if (
      body &&
      typeof body === "object" &&
      "email" in body &&
      typeof body.email === "string"
    ) {
      const email = body.email.trim().toLowerCase();
      if (email) return createHash("sha256").update(email).digest("hex");
    }
  } catch {
    // Malformed bodies still hit the IP budget; better-auth rejects them.
  }
  return null;
}

export function withSignInRateLimit(
  handler: (req: Request) => Promise<Response>,
): (req: Request) => Promise<Response> {
  return async (req) => {
    if (req.method === "POST" && SIGN_IN_PATH.test(new URL(req.url).pathname)) {
      const res = await checkPrepkitRateLimit("prepkit.auth.signIn", {
        ip: clientIpFromHeaders(req.headers),
        subject: await emailSubject(req),
      });
      if (!res.ok) {
        return Response.json(
          {
            code: "TOO_MANY_REQUESTS",
            message: translateError(
              "tooManyRequests",
              localeFromHeaders(req.headers),
            ),
          },
          {
            status: 429,
            headers: {
              "Retry-After": String(Math.ceil(res.retryAfterMs / 1000)),
            },
          },
        );
      }
    }
    return handler(req);
  };
}
