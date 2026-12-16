// @vitest-environment node
import { describe, expect, it } from "vitest";

import { EventEmitter } from "node:events";

import {
  isCancelledFetchPageError,
  isCancelledPrefetchConsole,
  isCancelledRequest,
  isUnloadNoise,
  matchesUnloadNoise,
  trackUnload,
} from "../../e2e/support/diagnostics";

type FakeRequest = { isNavigationRequest(): boolean; frame(): unknown };

/** The three events and the main-frame accessor the tracker uses. */
function fakePage() {
  const emitter = new EventEmitter();
  const mainFrame = { name: "main" };
  const page = Object.assign(emitter, { mainFrame: () => mainFrame });
  const request = (navigation: boolean, frame: unknown = mainFrame) =>
    ({
      isNavigationRequest: () => navigation,
      frame: () => frame,
    }) as FakeRequest;
  return {
    page: page as unknown as Parameters<typeof trackUnload>[0],
    emit: (event: string, value: FakeRequest) => emitter.emit(event, value),
    request,
    listeners: (event: string) => emitter.listenerCount(event),
  };
}

describe("browser diagnostic classification for the certification suites (prompt 58)", () => {
  it("treats only navigation cancellations as expected", () => {
    expect(isCancelledRequest("net::ERR_ABORTED")).toBe(true);
    expect(isCancelledRequest("Load request cancelled")).toBe(true);
    expect(isCancelledRequest("cancelled")).toBe(true);
    expect(
      isCancelledPrefetchConsole(
        "Failed to fetch RSC payload for http://localhost:3151/en/submit. Falling back to browser navigation. TypeError: Load failed",
      ),
    ).toBe(true);
    expect(
      isCancelledFetchPageError(
        "/localhost:3151/en/submit?_rsc=R_9feagsDRBuqyMJ due to access control checks.",
      ),
    ).toBe(true);
    expect(
      isCancelledFetchPageError(
        "Fetch API cannot load http://localhost:3151/api/auth/get-session due to access control checks.",
      ),
    ).toBe(true);
  });

  it.each([
    "net::ERR_CONNECTION_REFUSED",
    "net::ERR_FAILED",
    "net::ERR_NAME_NOT_RESOLVED",
    undefined,
  ])("keeps request failure %s as a failure", (failure) => {
    expect(isCancelledRequest(failure)).toBe(false);
  });

  it.each([
    "Failed to load resource: the server responded with a status of 404 (Not Found)",
    "Failed to load resource: the server responded with a status of 500 (Internal Server Error)",
    "ChunkLoadError: Loading chunk 4977 failed.\n(error: http://localhost:3151/_next/static/chunks/4977.js)",
    'Warning: Text content did not match. Server: "a" Client: "b"',
    "Hydration failed because the server rendered HTML didn't match the client.",
    "Failed to fetch RSC payload for http://localhost:3151/en/submit. Falling back to browser navigation. TypeError: Failed to fetch",
    "[prepkit] {event: prepkit_shell_error, shell: member, digest: null}",
    "TypeError: undefined is not an object (evaluating 'a.b')",
    "Refused to load the script because it violates the Content Security Policy",
  ])("keeps console error %j as a failure", (text) => {
    expect(isCancelledPrefetchConsole(text)).toBe(false);
  });

  it.each([
    "TypeError: undefined is not an object (evaluating 'a.b')",
    "Fetch API cannot load https://third-party.example/collect due to access control checks.",
    "Unhandled Promise Rejection: Error: boom",
  ])("keeps page error %j as a failure", (message) => {
    expect(isCancelledFetchPageError(message)).toBe(false);
  });

  const CHUNK =
    "ChunkLoadError: Loading chunk 4089 failed.\n(error: http://localhost:3151/_next/static/chunks/app/page-299af80c4b3293e0.js)";
  const SHELL =
    "[prepkit] {event: prepkit_shell_error, shell: member, digest: null}";

  it("recognises what a document logs while a full navigation replaces it", () => {
    for (const text of [
      CHUNK,
      SHELL,
      // WebKit's page-error form of the same rejected chunk.
      "Loading chunk 688 failed.\n(error: http://localhost:3276/_next/static/chunks/688.js)",
      "Load failed",
      "TypeError: Load failed",
      "Error: Connection closed.\n    at t (http://localhost:3152/_next/static/chunks/987.js:1:17775)",
    ])
      expect(matchesUnloadNoise(text)).toBe(true);
    for (const text of [
      "TypeError: undefined is not an object",
      "Load failed for the profile",
      "Database error: Connection closed.",
      "Hydration failed because the server rendered HTML didn't match",
      "Failed to load resource: the server responded with a status of 404 (Not Found)",
    ])
      expect(matchesUnloadNoise(text)).toBe(false);
  });

  it("ignores unload noise only while a main-frame document request is in flight", () => {
    const { page, emit, request, listeners } = fakePage();
    // Untracked page: nothing is ever classified.
    expect(isUnloadNoise(page, CHUNK)).toBe(false);
    trackUnload(page);
    trackUnload(page);
    expect(listeners("request")).toBe(1);

    // No navigation under way: the same messages are real failures.
    expect(isUnloadNoise(page, CHUNK)).toBe(false);
    expect(isUnloadNoise(page, SHELL)).toBe(false);

    // Sub-resources and other frames do not open the window.
    emit("request", request(false));
    emit("request", request(true, { name: "iframe" }));
    expect(isUnloadNoise(page, "TypeError: Load failed")).toBe(false);

    const navigation = request(true);
    emit("request", navigation);
    expect(isUnloadNoise(page, CHUNK)).toBe(true);
    expect(isUnloadNoise(page, SHELL)).toBe(true);
    expect(isUnloadNoise(page, "TypeError: Load failed")).toBe(true);
    // Anything else stays a failure even then.
    expect(isUnloadNoise(page, "TypeError: undefined is not an object")).toBe(
      false,
    );

    emit("requestfinished", navigation);
    expect(isUnloadNoise(page, CHUNK)).toBe(false);

    // A failed navigation closes the window too, and never goes negative.
    emit("request", navigation);
    emit("requestfailed", navigation);
    emit("requestfailed", navigation);
    expect(isUnloadNoise(page, SHELL)).toBe(false);
    emit("request", navigation);
    expect(isUnloadNoise(page, SHELL)).toBe(true);
  });
});
