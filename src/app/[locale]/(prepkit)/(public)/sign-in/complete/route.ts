import { NextResponse } from "next/server";

import { parseLocale } from "@/lib/i18n/config";
import { returnPathFromQuery } from "@/lib/prepkit/account-access";
import {
  PREPKIT_PATHS,
  authFlowHref,
  landingPathFor,
} from "@/lib/prepkit/shell";
import { absoluteSiteUrl } from "@/lib/seo/site";
import { getShellViewer } from "@/server/prepkit/shell-viewer";

/**
 * Post-sign-in landing. better-auth redirects here after it sets the session
 * cookie. The member lands on the validated return path, otherwise on the
 * member home. A route handler answers with a real
 * 307 instead of a streamed client-side redirect.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ locale: string }> },
) {
  const locale = parseLocale((await params).locale);
  const query = Object.fromEntries(new URL(request.url).searchParams);
  const next = returnPathFromQuery(query, locale);
  const viewer = await getShellViewer();
  const target =
    viewer.status === "member"
      ? landingPathFor(next, locale)
      : authFlowHref(locale, PREPKIT_PATHS.signInVerify, next, {
          state: "failed",
        });
  // Never resolve against `request.url`: behind the reverse proxy its origin is
  // the container bind address (`https://0.0.0.0:3000`), not the public host.
  const destination = new URL(absoluteSiteUrl(target as `/${string}`));
  const response = NextResponse.redirect(destination, 307);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
