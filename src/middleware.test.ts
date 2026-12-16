// @vitest-environment node
//
// `NextRequest`/`NextResponse` need the undici globals Node provides; the
// jsdom default environment shadows `Request`/`Headers` with implementations
// next/server rejects.

import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  PREPKIT_HTTP_STATUS_HEADER,
  PREPKIT_PATH_HEADER,
} from "@/lib/prepkit/request-path";
import { CSP_HEADER, NONCE_HEADER } from "@/lib/security/csp";
import middleware, { config } from "./middleware";

function request(path: string) {
  return new NextRequest(new URL(path, "http://localhost:3000"));
}

/** The nonce the response's CSP actually advertises. */
function nonceOf(policy: string | null): string | undefined {
  return policy?.match(/'nonce-([^']+)'/)?.[1];
}

/**
 * Request headers next-intl forwarded into the rewrite. Next transports them
 * on the response using the `x-middleware-request-*` convention, which is how
 * a Server Component ends up seeing them via `headers()`.
 */
function forwardedRequestHeader(
  response: Response,
  name: string,
): string | null {
  return response.headers.get(`x-middleware-request-${name}`);
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("middleware", async () => {
  it("moves the old sign-in path before locale rendering", async () => {
    const login = await middleware(request("/en/login"));
    expect(login.status).toBe(301);
    expect(login.headers.get("location")).toBe(
      "http://localhost:3000/en/sign-in",
    );
    expect(login.headers.get(CSP_HEADER)).toContain("default-src 'self'");

    // Pages of the earlier product are ordinary unknown pages now.
    for (const path of [
      "/ar/dashboard/history",
      "/ar/generator",
      "/en/pricing",
    ])
      expect((await middleware(request(path))).headers.get("location")).toBe(
        null,
      );
  });

  it.each(["/en", "/ar/search", "/en/member", "/en/legal/privacy"])(
    "does not move %s",
    async (path) => {
      const req = request(path);
      if (path.includes("/member")) {
        req.cookies.set("better-auth.session_token", "opaque-fixture");
      }
      const response = await middleware(req);
      expect(response.headers.get("x-middleware-rewrite")).not.toContain(
        "/api/prepkit/retired",
      );
    },
  );

  it("sets an enforcing CSP on the response", async () => {
    const response = await middleware(request("/en"));
    const policy = response.headers.get(CSP_HEADER);

    expect(policy).toBeTruthy();
    // Report-only would let every violation through; this ships enforcing.
    expect(response.headers.get("content-security-policy-report-only")).toBe(
      null,
    );
    // `style-src` legitimately carries `'unsafe-inline'`; `script-src` must
    // never, or the nonce buys nothing.
    expect(policy).toMatch(/script-src (?![^;]*'unsafe-inline')[^;]*;/);
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("object-src 'none'");
    expect(nonceOf(policy)).toMatch(/^[A-Za-z0-9+/_-]+={0,2}$/);
  });

  it("hands the same nonce to the render that the browser will enforce", async () => {
    const req = request("/en");
    const response = await middleware(req);

    const advertised = nonceOf(response.headers.get(CSP_HEADER));
    // What `src/app/[locale]/layout.tsx` reads to nonce the GA scripts.
    expect(req.headers.get(NONCE_HEADER)).toBe(advertised);
    // What Next parses to nonce its own inline flight scripts. A mismatch
    // here means the page ships scripts the response header will block.
    expect(nonceOf(req.headers.get(CSP_HEADER))).toBe(advertised);
  });

  it("forwards both headers into the rewritten request", async () => {
    const response = await middleware(request("/en/pricing"));

    // Proves the values survive next-intl's `NextResponse.rewrite(url, {
    // request: { headers } })` — without this the render sees neither.
    expect(response.headers.get("x-middleware-rewrite")).toBeTruthy();
    expect(forwardedRequestHeader(response, NONCE_HEADER)).toBe(
      nonceOf(response.headers.get(CSP_HEADER)),
    );
    expect(forwardedRequestHeader(response, CSP_HEADER)).toBe(
      response.headers.get(CSP_HEADER),
    );
  });

  it("mints a fresh nonce per request", async () => {
    const first = nonceOf(
      (await middleware(request("/en"))).headers.get(CSP_HEADER),
    );
    const second = nonceOf(
      (await middleware(request("/en"))).headers.get(CSP_HEADER),
    );

    expect(first).toBeTruthy();
    expect(first).not.toBe(second);
  });

  it("keeps locale routing intact", async () => {
    const redirect = await middleware(request("/"));

    expect(redirect.status).toBe(307);
    expect(redirect.headers.get("location")).toBe("http://localhost:3000/en");
    // The policy has to ride along on the redirect too — a CSP-less hop is
    // still a response the browser renders on error.
    expect(redirect.headers.get(CSP_HEADER)).toContain("default-src 'self'");
  });

  it("follows the stored language choice for a bare URL and never rewrites it (P1-1)", async () => {
    const chosen = request("/search?q=graph");
    chosen.cookies.set("NEXT_LOCALE", "fr");
    const redirect = await middleware(chosen);
    expect(redirect.status).toBe(307);
    expect(redirect.headers.get("location")).toBe(
      "http://localhost:3000/fr/search?q=graph",
    );
    expect(redirect.headers.get(CSP_HEADER)).toContain("default-src 'self'");

    // Without a choice the browser language decides.
    const browser = request("/");
    browser.headers.set("accept-language", "de-DE,de;q=0.9");
    expect((await middleware(browser)).headers.get("location")).toBe(
      "http://localhost:3000/de",
    );

    // Visiting another locale's URL leaves the stored choice untouched.
    const visit = request("/ja");
    visit.cookies.set("NEXT_LOCALE", "fr");
    const page = await middleware(visit);
    expect(page.headers.get("location")).toBeNull();
    expect(page.headers.get("set-cookie") ?? "").not.toContain("NEXT_LOCALE");
  });

  it("fails an unsupported two-letter locale as a direct localized 404 rewrite", async () => {
    const req = request("/zz/browse");
    const response = await middleware(req);
    expect(response.headers.get("x-middleware-rewrite")).toContain(
      "/api/prepkit/gone",
    );
    expect(req.headers.get(PREPKIT_HTTP_STATUS_HEADER)).toBe("404");
  });

  it("overwrites forwarded host and protocol before locale alternate generation", async () => {
    const req = request("/en/browse");
    req.headers.set("x-forwarded-host", "spoofed.example");
    req.headers.set("x-forwarded-proto", "http");
    await middleware(req);
    expect(req.headers.get("x-forwarded-host")).toBe("localhost:3000");
    expect(req.headers.get("x-forwarded-proto")).toBe("http");
  });

  it("emits no hreflang Link header, so page metadata is the only source", async () => {
    // Prompt 58: the next-intl header listed every locale for every path,
    // tagged Chinese as `zh`, and pointed x-default at the redirecting root,
    // which contradicted the per-page annotations from prompt 50.
    for (const path of ["/en", "/en/search", "/zh/browse", "/ar/legal/terms"]) {
      const response = await middleware(request(path));
      expect(response.headers.get("link") ?? "").not.toMatch(/hreflang/i);
    }
  });

  it("marks non-allowlisted query variants noindex,follow without blocking links", async () => {
    const response = await middleware(
      request("/en/browse?type=course&sort=newest"),
    );
    expect(response.headers.get("x-robots-tag")).toBe("noindex, follow");
  });

  it("moves the retired search category= name to topic= in one 301 (prompt 64 P1-8)", async () => {
    const response = await middleware(
      request("/fr/search?q=graph&category=algorithms&topic=trees&sort=newest"),
    );
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/fr/search?q=graph&sort=newest&topic=trees&topic=algorithms",
    );
    const kept = await middleware(request("/fr/search?topic=trees"));
    expect(kept.status).not.toBe(301);
  });

  it("turns a resolved detail slug rename into one permanent redirect", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ slug: "new-listing-slug" }),
    );
    const response = await middleware(request("/en/listings/old-listing-slug"));
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/en/listings/new-listing-slug",
    );
    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: "/api/prepkit/seo-status",
        search: "?family=listings&slug=old-listing-slug",
      }),
      expect.objectContaining({ cache: "no-store" }),
    );
  });

  it("asks the loopback port first and keeps the page up when it fails (prompt 64 P0-1)", async () => {
    vi.stubEnv("PORT", "3000");
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(Response.json({}));
    const response = await middleware(
      request("/en/questions/invert-binary-tree"),
    );
    expect(response.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const [first, second] = fetchSpy.mock.calls.map(
      ([url]) => new URL(String(url)),
    );
    expect(first?.origin).toBe("http://127.0.0.1:3000");
    expect(second?.origin).toBe("http://localhost:3000");
    expect(second?.search).toBe("?family=questions&slug=invert-binary-tree");
  });

  it("falls back after a non-OK status answer as well", async () => {
    vi.stubEnv("PORT", "3000");
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(null, { status: 502 }))
      .mockResolvedValueOnce(Response.json({ missing: true }));
    const req = request("/en/questions/unknown-question");
    await middleware(req);
    expect(req.headers.get(PREPKIT_HTTP_STATUS_HEADER)).toBe("404");
  });

  it("answers 503 noindex only when no status origin answers", async () => {
    vi.stubEnv("PORT", "3000");
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new TypeError("fetch failed"));
    const response = await middleware(
      request("/en/questions/invert-binary-tree"),
    );
    expect(response.status).toBe(503);
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("serves the company AI-policy index instead of resolving it as a company slug", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json({ missing: true }));
    const req = request("/en/companies/ai-policies");
    const response = await middleware(req);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(response.headers.get("x-middleware-rewrite") ?? "").not.toContain(
      "/api/prepkit/gone",
    );
    expect(req.headers.get(PREPKIT_HTTP_STATUS_HEADER)).toBeNull();
  });

  it("serves the path picker instead of resolving it as a roadmap slug (prompt 68)", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json({ missing: true }));
    const req = request("/en/roadmaps/start");
    const response = await middleware(req);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(response.headers.get("x-middleware-rewrite") ?? "").not.toContain(
      "/api/prepkit/gone",
    );
    expect(req.headers.get(PREPKIT_HTTP_STATUS_HEADER)).toBeNull();
  });

  it("serves a help topic without treating it as a directory family slug (prompt 71)", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json({ missing: true }));
    const req = request("/en/help/save-a-resource");
    const response = await middleware(req);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(response.headers.get("x-middleware-rewrite") ?? "").not.toContain(
      "/api/prepkit/gone",
    );
    expect(req.headers.get(PREPKIT_HTTP_STATUS_HEADER)).toBeNull();
  });

  it.each([
    [{ missing: true }, "404"],
    [{ gone: true }, "410"],
  ] as const)(
    "rewrites terminal detail state %j with the real status hint",
    async (state, status) => {
      vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(state));
      const req = request("/ar/listings/terminal-slug");
      const response = await middleware(req);
      expect(response.headers.get("x-middleware-rewrite")).toContain(
        "/api/prepkit/gone",
      );
      expect(req.headers.get(PREPKIT_HTTP_STATUS_HEADER)).toBe(status);
    },
  );

  it("overwrites a spoofed shell path with the actual path and query", async () => {
    const req = request("/ar/search?q=graph&topic=algorithms");
    req.headers.set(PREPKIT_PATH_HEADER, "/ar/member/settings");
    const response = await middleware(req);
    expect(req.headers.get(PREPKIT_PATH_HEADER)).toBe(
      "/ar/search?q=graph&topic=algorithms",
    );
    expect(forwardedRequestHeader(response, PREPKIT_PATH_HEADER)).toBe(
      "/ar/search?q=graph&topic=algorithms",
    );
  });

  it.each(["/en/member", "/ar/member/settings?q=1"])(
    "redirects anonymous private route %s before rendering",
    async (path) => {
      const response = await middleware(request(path));
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/sign-in");
      expect(response.headers.get(CSP_HEADER)).toContain("default-src 'self'");
    },
  );

  it("delegates a private route when either better-auth cookie name exists", async () => {
    for (const name of [
      "better-auth.session_token",
      "__Secure-better-auth.session_token",
    ]) {
      const req = request("/en/member");
      req.cookies.set(name, "opaque-fixture");
      expect(
        (await middleware(req)).headers.get("x-middleware-rewrite"),
      ).toBeTruthy();
    }
  });

  it("serves every locale, including RTL Arabic, under the same policy", async () => {
    for (const locale of ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"]) {
      const response = await middleware(request(`/${locale}`));

      expect(response.headers.get("x-middleware-rewrite")).toContain(
        `/${locale}`,
      );
      expect(response.headers.get(CSP_HEADER)).toContain("frame-ancestors");
    }
  });

  it("relaxes eval only when NODE_ENV is development", async () => {
    expect(
      (await middleware(request("/en"))).headers.get(CSP_HEADER),
    ).not.toContain("'unsafe-eval'");

    vi.stubEnv("NODE_ENV", "development");

    expect(
      (await middleware(request("/en"))).headers.get(CSP_HEADER),
    ).toContain("'unsafe-eval'");
  });

  it("404s unknown root files", async () => {
    const unknown = await middleware(request("/p58-unknown.txt"));
    expect(unknown.headers.get("x-middleware-rewrite")).toContain(
      "/api/prepkit/gone?kind=missing&locale=en",
    );
  });

  it("matches locale pages and root files without matching nested API or assets", async () => {
    // The single-segment matcher adds root metadata/unknown-file handling;
    // nested API and framework assets remain outside locale middleware.
    expect(config.matcher).toEqual([
      "/((?!api|_next|_vercel|.*\\..*).*)",
      "/:file",
    ]);
  });
});

it("checks support ownership before streaming a foreign-ticket 404", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ authenticated: true, missing: true }));
  const req = request("/en/member/support/pk-12345678");
  req.cookies.set("better-auth.session_token", "opaque-fixture");
  const response = await middleware(req);
  expect(response.headers.get("x-middleware-rewrite")).toContain(
    "/api/prepkit/gone",
  );
  expect(forwardedRequestHeader(response, PREPKIT_HTTP_STATUS_HEADER)).toBe(
    "404",
  );
  expect(fetch).toHaveBeenCalledWith(
    expect.any(URL),
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ publicId: "pk-12345678" }),
    }),
  );
});
