/**
 * Classification of browser diagnostics that a navigation causes by
 * interrupting work that was already in flight (prompt 58, first full WebKit
 * run of every suite).
 *
 * Next prefetches the routes behind visible links. When the test, or a
 * visitor, navigates before a prefetch finishes, the browser cancels that
 * fetch. Chromium reports the cancel as `net::ERR_ABORTED` on the request,
 * which the suites already ignored. WebKit reports the same cancel as a
 * console error from Next ("Failed to fetch RSC payload … Load failed") and
 * as a page error ("… due to access control checks."). Nothing is broken:
 * Next falls back to a normal navigation and the destination still has to
 * render for the test to pass.
 *
 * Anything else stays a failure: a 4xx or 5xx response, a script that cannot
 * load, a hydration warning, an application error.
 */

import type { Page, Request } from "@playwright/test";

/**
 * Second class, same cause. When a full navigation replaces a
 * document that is still fetching a route payload or loading a route chunk,
 * WebKit rejects that work before the old document goes away. React logs the
 * rejection ("Load failed", "ChunkLoadError: Loading chunk N failed") and the
 * shell's error boundary logs `prepkit_shell_error`. Chromium has one form of
 * its own: a streamed route payload that is cut off is logged by React as
 * "Error: Connection closed.". The messages carry no
 * reliable URL, so they are classified by time: they are ignored only while
 * a main-frame document request is in flight, that is, while the old
 * document is being replaced. The same messages at any other moment fail the
 * test, and a chunk the server cannot serve also produces a failed response,
 * which every suite records separately.
 */
const UNLOAD_NOISE =
  /^Loading chunk \S+ failed\.|ChunkLoadError: Loading chunk \S+ failed|^(?:TypeError: )?Load failed$|^Error: Connection closed\.|prepkit_shell_error/;

const documentRequests = new WeakMap<Page, { pending: number }>();

/** Start counting main-frame document requests for a page. Call once. */
export function trackUnload(page: Page): void {
  if (documentRequests.has(page)) return;
  const state = { pending: 0 };
  documentRequests.set(page, state);
  const isDocument = (request: Request) =>
    request.isNavigationRequest() && request.frame() === page.mainFrame();
  page.on("request", (request) => {
    if (isDocument(request)) state.pending += 1;
  });
  const settle = (request: Request) => {
    if (isDocument(request)) state.pending = Math.max(0, state.pending - 1);
  };
  page.on("requestfinished", settle);
  page.on("requestfailed", settle);
}

/** True for an error the outgoing document logged while being replaced. */
export function isUnloadNoise(page: Page, text: string): boolean {
  return (
    (documentRequests.get(page)?.pending ?? 0) > 0 && UNLOAD_NOISE.test(text)
  );
}

/** The pure part of {@link isUnloadNoise}, for unit tests. */
export function matchesUnloadNoise(text: string): boolean {
  return UNLOAD_NOISE.test(text);
}

/** Request-failure texts the engines use for a cancelled request. */
const CANCELLED_REQUEST = new Set([
  "net::ERR_ABORTED",
  "Load request cancelled",
  "cancelled",
]);

const CANCELLED_RSC_FETCH =
  /Failed to fetch RSC payload for \S+\. Falling back to browser navigation\.[\s\S]*Load failed/;

const CANCELLED_FETCH_PAGE_ERROR = /due to access control checks\.$/;

/** True for a request the browser cancelled because the page moved on. */
export function isCancelledRequest(failureText: string | undefined): boolean {
  return CANCELLED_REQUEST.has(failureText ?? "");
}

/** True for WebKit's console report of a cancelled speculative RSC fetch. */
export function isCancelledPrefetchConsole(text: string): boolean {
  return CANCELLED_RSC_FETCH.test(text);
}

/** True for WebKit's page error for a same-origin fetch cancelled mid-flight. */
export function isCancelledFetchPageError(message: string): boolean {
  return (
    CANCELLED_FETCH_PAGE_ERROR.test(message) &&
    /(?:_rsc=|\/api\/auth\/get-session|\/api\/trpc\/)/.test(message)
  );
}
