import { routing } from "@/i18n/routing";
import {
  LOCALE_COOKIE,
  preferredLocaleRedirect,
} from "@/lib/i18n/locale-preference";
import { isLegalSlug } from "@/lib/prepkit/legal";
import { movedPath } from "@/lib/prepkit/moved-paths";
import { retiredSearchParamTarget } from "@/lib/prepkit/navigation";
import { isStaticFamilyChild } from "@/lib/prepkit/navigation";
import {
  PREPKIT_HTTP_STATUS_HEADER,
  PREPKIT_PATH_HEADER,
  anonymousPrivateRedirect,
  publicCacheControl,
  requestPathHeaderValue,
} from "@/lib/prepkit/request-path";
import { invalidParamTarget } from "@/lib/prepkit/route-params";
import {
  CSP_HEADER,
  NONCE_HEADER,
  buildContentSecurityPolicy,
  generateNonce,
} from "@/lib/security/csp";
import { siteConfig } from "@/lib/seo/site";
import createMiddleware from "next-intl/middleware";
import { type NextRequest, NextResponse } from "next/server";

const handleI18nRouting = createMiddleware(routing);

/**
 * Locale routing + the per-request Content-Security-Policy nonce.
 *
 * The nonce has to be minted here because it must be unique per request and
 * has to exist before the render starts. It is written in three places, and
 * all three are load-bearing:
 *
 * 1. `request.headers[x-nonce]` — how `src/app/[locale]/layout.tsx` reads the
 *    value back out (a Server Component cannot see response headers).
 * 2. `request.headers[content-security-policy]` — Next parses the nonce out of
 *    this header to stamp its own inline bootstrap/flight `<script>` tags.
 *    Without it the app ships un-nonced inline scripts and never hydrates.
 * 3. `response.headers[content-security-policy]` — what the browser enforces.
 *
 * It also forwards the current path and query as `x-prepkit-path` so the
 * PrepKit shells can build a safe return destination when a session is
 * missing or expired (layouts cannot read the URL themselves), and sends a
 * visitor with no session cookie away from `/member` with a real 307
 * before rendering starts.
 *
 * A page that moved (`@/lib/prepkit/moved-paths`) is redirected before
 * anything renders.
 *
 * Mutating `request.headers` before delegating is deliberate: next-intl's
 * middleware copies the incoming headers into the rewrite it returns
 * (`NextResponse.rewrite(url, { request: { headers } })`), so anything set
 * here reaches the render. Delegating rather than re-implementing keeps
 * locale prefixing and cookie sync intact. hreflang lives in page metadata
 * only (`alternateLinks: false` in `src/i18n/routing.ts`).
 *
 */
/**
 * The detail-slug state (missing, gone, renamed) from the private status
 * route. Prompt 64 P0-1: a single call to the public canonical host went
 * out through TLS and the reverse proxy and back, and any slow or dropped
 * answer turned a healthy page into a 503. The server's own loopback port
 * is asked first and the canonical host once more as a fallback, each
 * with its own bound, so one transient failure no longer fails the page.
 * `null` means neither answered; the caller then fails closed with 503.
 */
async function readSeoStatus(
  canonical: URL,
  family: string,
  slug: string,
): Promise<{ gone?: boolean; missing?: boolean; slug?: unknown } | null> {
  const port = process.env.PORT;
  const origins = [
    ...(port && /^\d{2,5}$/.test(port) ? [`http://127.0.0.1:${port}`] : []),
    canonical.origin,
  ];
  for (const origin of origins) {
    try {
      const statusUrl = new URL("/api/prepkit/seo-status", origin);
      statusUrl.searchParams.set("family", family);
      statusUrl.searchParams.set("slug", slug);
      const result = await fetch(statusUrl, {
        cache: "no-store",
        signal: AbortSignal.timeout(origins.length > 1 ? 5000 : 10000),
      });
      if (!result.ok) continue;
      const value = await result.json();
      if (value && typeof value === "object" && !Array.isArray(value))
        return value;
    } catch {
      // Try the next origin.
    }
  }
  return null;
}

export default async function middleware(request: NextRequest) {
  const nonce = generateNonce();
  const csp = buildContentSecurityPolicy({
    nonce,
    isDevelopment: process.env.NODE_ENV === "development",
  });

  request.headers.set(NONCE_HEADER, nonce);
  request.headers.set(CSP_HEADER, csp);
  // Always overwrite, so a client-supplied value never reaches a layout.
  request.headers.delete(PREPKIT_PATH_HEADER);
  request.headers.delete(PREPKIT_HTTP_STATUS_HEADER);
  const path = requestPathHeaderValue(
    request.nextUrl.pathname,
    request.nextUrl.search,
  );
  if (path) request.headers.set(PREPKIT_PATH_HEADER, path);

  // Root metadata/assets bypass locale rendering. Unknown dotted paths would
  // otherwise be mistaken for a locale and lose their server-rendered 404 UI.
  if (/^\/[^/]+\.[^/]+$/.test(request.nextUrl.pathname)) {
    const rootFiles = new Set([
      "/robots.txt",
      "/llms.txt",
      "/llms-full.txt",
      "/sitemap.xml",
      "/directory-sitemap.xml",
      "/legal-sitemap.xml",
      "/image-sitemap.xml",
      "/indexnow.txt",
      "/site.webmanifest",
      "/manifest.webmanifest",
      "/favicon.ico",
      "/apple-touch-icon.png",
    ]);
    if (rootFiles.has(request.nextUrl.pathname)) return NextResponse.next();
    request.headers.set(PREPKIT_HTTP_STATUS_HEADER, "404");
    const target = new URL(
      "/api/prepkit/gone?kind=missing&locale=en",
      request.url,
    );
    const response = NextResponse.rewrite(target, {
      request: { headers: request.headers },
    });
    response.headers.set(CSP_HEADER, csp);
    return response;
  }
  if (["/api", "/_next", "/_vercel"].includes(request.nextUrl.pathname))
    return NextResponse.next();

  const normalized =
    request.nextUrl.pathname.replace(/\/+$/, "").toLowerCase() || "/";
  const localeCandidate = normalized.split("/")[1];
  if (
    localeCandidate &&
    /^[a-z]{2}$/.test(localeCandidate) &&
    localeCandidate !== "og" &&
    !routing.locales.some((locale) => locale === localeCandidate)
  ) {
    request.headers.set(PREPKIT_HTTP_STATUS_HEADER, "404");
    const response = NextResponse.rewrite(
      new URL("/api/prepkit/gone", request.url),
      {
        request: { headers: request.headers },
      },
    );
    response.headers.set(CSP_HEADER, csp);
    return response;
  }
  const canonical = new URL(siteConfig.url);
  const permanentRedirect = (target: URL) => {
    if (
      (request.headers.get("host") ?? request.nextUrl.host) !== canonical.host
    ) {
      // Preserve the fully resolved destination even when host, case and slug
      // need normalization together; the public response must be one 301.
      request.headers.set(
        PREPKIT_PATH_HEADER,
        `${target.pathname}${target.search}`,
      );
      return NextResponse.rewrite(
        new URL("/api/prepkit/canonical", request.url),
        {
          request: { headers: request.headers },
        },
      );
    }
    return NextResponse.redirect(target, 301);
  };
  const movedSearch = retiredSearchParamTarget(
    request.nextUrl.pathname,
    request.nextUrl.search,
  );
  if (movedSearch) {
    const redirect = permanentRedirect(new URL(movedSearch, canonical));
    redirect.headers.set(CSP_HEADER, csp);
    return redirect;
  }
  // Prompt 70 P1-4/P1-5: a declared parameter with an invalid value, and
  // the retired `rev` pin, move permanently (308) to the URL without them,
  // before anything streams. Unknown parameters are left alone.
  const invalidParams = invalidParamTarget(
    request.nextUrl.pathname,
    request.nextUrl.search,
  );
  if (invalidParams) {
    const redirect = NextResponse.redirect(
      new URL(invalidParams, canonical),
      308,
    );
    redirect.headers.set(CSP_HEADER, csp);
    return redirect;
  }
  const moved = movedPath(normalized);
  if (moved) {
    const redirect = permanentRedirect(new URL(moved, canonical));
    redirect.headers.set(CSP_HEADER, csp);
    return redirect;
  }

  const detail =
    /^\/(en|es|fr|de|ar|ru|zh|ja)\/(listings|companies|questions|roadmaps|categories|types|best|topics|languages|legal)\/([^/]+)$/.exec(
      normalized,
    );
  // A static child route under a detail family (the company AI-policy
  // index) is a page of its own, not a slug to resolve.
  if (
    detail &&
    !isStaticFamilyChild(detail[2] as string, detail[3] as string)
  ) {
    let state: { gone?: boolean; missing?: boolean; slug?: unknown };
    if (detail[2] === "legal") {
      state = { missing: !isLegalSlug(detail[3] as string) };
    } else {
      const value = await readSeoStatus(
        canonical,
        detail[2] as string,
        detail[3] as string,
      );
      if (!value)
        return new NextResponse(null, {
          status: 503,
          headers: { "X-Robots-Tag": "noindex" },
        });
      state = value;
    }
    if (state.gone === true || state.missing === true) {
      request.headers.set(
        PREPKIT_HTTP_STATUS_HEADER,
        state.missing === true ? "404" : "410",
      );
      const target = new URL("/api/prepkit/gone", request.url);
      target.searchParams.set("locale", detail[1] as string);
      if (state.missing === true) target.searchParams.set("kind", "missing");
      const response = NextResponse.rewrite(target, {
        request: { headers: request.headers },
      });
      response.headers.set(CSP_HEADER, csp);
      return response;
    }
    if (typeof state.slug === "string" && /^[a-z0-9-]+$/.test(state.slug))
      return permanentRedirect(
        new URL(`/${detail[1]}/${detail[2]}/${state.slug}`, canonical),
      );
  }
  if (
    normalized !== request.nextUrl.pathname ||
    (request.headers.get("host") ?? request.nextUrl.host) !== canonical.host ||
    (request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ??
      request.nextUrl.protocol.slice(0, -1)) !== canonical.protocol.slice(0, -1)
  ) {
    const target = new URL(normalized, canonical);
    target.search = request.nextUrl.search;
    return permanentRedirect(target);
  }

  // Keep next-intl HTTP alternates on the verified canonical host as well.
  request.headers.set("x-forwarded-host", canonical.host);
  request.headers.set("x-forwarded-proto", canonical.protocol.slice(0, -1));

  const signIn = anonymousPrivateRedirect(
    request.nextUrl.pathname,
    request.nextUrl.search,
    request.cookies.getAll().map((cookie) => cookie.name),
  );
  if (signIn) {
    const redirect = NextResponse.redirect(new URL(signIn, canonical), 307);
    redirect.headers.set(CSP_HEADER, csp);
    return redirect;
  }

  const support =
    /^\/(en|es|fr|de|ar|ru|zh|ja)\/member\/support\/([^/]+)$/.exec(normalized);
  if (support && support[2] !== "new") {
    try {
      const result = await fetch(
        new URL("/api/prepkit/support-status", canonical),
        {
          method: "POST",
          cache: "no-store",
          signal: AbortSignal.timeout(10000),
          headers: {
            "Content-Type": "application/json",
            Cookie: request.headers.get("cookie") ?? "",
          },
          body: JSON.stringify({ publicId: support[2] }),
        },
      );
      if (!result.ok) throw new Error("support_status_unavailable");
      const state = await result.json();
      if (
        typeof state?.authenticated !== "boolean" ||
        typeof state?.missing !== "boolean"
      )
        throw new Error("support_status_invalid");
      if (state.authenticated && state.missing) {
        request.headers.set(PREPKIT_HTTP_STATUS_HEADER, "404");
        const target = new URL("/api/prepkit/gone", request.url);
        target.search = new URLSearchParams({
          locale: support[1] as string,
          kind: "missing",
        }).toString();
        const response = NextResponse.rewrite(target, {
          request: { headers: request.headers },
        });
        response.headers.set(CSP_HEADER, csp);
        return response;
      }
    } catch {
      return new NextResponse(null, {
        status: 503,
        headers: { "X-Robots-Tag": "noindex", "Cache-Control": "no-store" },
      });
    }
  }

  // P1-1: a bare URL follows this device's stored language choice; without
  // one, next-intl picks the browser language (its cookie sync is off).
  const preferred = preferredLocaleRedirect(
    request.nextUrl.pathname,
    request.nextUrl.search,
    request.cookies.get(LOCALE_COOKIE)?.value,
  );
  if (preferred) {
    const redirect = NextResponse.redirect(new URL(preferred, canonical), 307);
    redirect.headers.set(CSP_HEADER, csp);
    return redirect;
  }

  const response = handleI18nRouting(request);
  response.headers.set(CSP_HEADER, csp);
  // Prompt 70 P1-2: anonymous public pages may sit in a shared cache for a
  // minute. Any request with a session cookie, and every private path,
  // keeps the framework's `private, no-store`.
  const cacheControl = publicCacheControl(
    request.method,
    request.nextUrl.pathname,
    request.cookies.getAll().map((cookie) => cookie.name),
    {
      flight:
        request.headers.has("rsc") ||
        request.headers.has("next-router-prefetch") ||
        request.headers.has("next-router-state-tree") ||
        request.nextUrl.searchParams.has("_rsc"),
      query: Boolean(request.nextUrl.searchParams.get("q")?.trim()),
    },
  );
  // A response that sets a cookie is never shared.
  if (cacheControl && !response.headers.has("set-cookie"))
    response.headers.set("Cache-Control", cacheControl);
  if (
    request.nextUrl.search &&
    [...request.nextUrl.searchParams.keys()].some(
      (key) => !key.startsWith("utm_"),
    )
  )
    response.headers.set("X-Robots-Tag", "noindex, follow");

  return response;
}

export const config = {
  matcher: ["/((?!api|_next|_vercel|.*\\..*).*)", "/:file"],
};
