/**
 * Prompt 70 V.4: one shared fixture that fails a test on any browser console
 * error or page error, in every page of the test (the default context and
 * any context the test opens with `browser.newContext()`).
 *
 * The allowlist is the existing navigation-noise classification in
 * `./diagnostics.ts`, nothing more:
 * - `isCancelledPrefetchConsole`: WebKit logs a speculative RSC fetch that a
 *   navigation cancelled; Next falls back to a document navigation.
 * - `isCancelledFetchPageError`: WebKit's page error for the same cancel of
 *   a same-origin RSC, session or tRPC fetch.
 * - `isUnloadNoise`: chunk, "Load failed" and "Connection closed." errors
 *   logged only while the old document is being replaced.
 * A spec that deliberately provokes an error (an offline drill, a refused
 * request) declares it with `allowConsoleError(page, pattern)`; each such
 * call names the message it expects.
 */
import {
  type BrowserContext,
  type Page,
  test as base,
  expect,
} from "@playwright/test";

import {
  isCancelledFetchPageError,
  isCancelledPrefetchConsole,
  isUnloadNoise,
  trackUnload,
} from "./diagnostics";

type Allowed = { pattern: RegExp; source?: RegExp };
const allowed = new WeakMap<Page, Allowed[]>();

/**
 * Declare one expected console error for this page, by message pattern and,
 * for a failed resource, the resource's URL.
 */
export function allowConsoleError(
  page: Page,
  pattern: RegExp,
  source?: RegExp,
): void {
  allowed.set(page, [...(allowed.get(page) ?? []), { pattern, source }]);
}

function isAllowed(page: Page, text: string, url = ""): boolean {
  return (allowed.get(page) ?? []).some(
    ({ pattern, source }) =>
      pattern.test(text) && (source === undefined || source.test(url)),
  );
}

type Problem = {
  page: string;
  kind: "console" | "pageerror";
  text: string;
  /** The resource a "Failed to load resource" message is about. */
  source?: string;
};

function watch(page: Page, problems: Problem[]) {
  trackUnload(page);
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (isCancelledPrefetchConsole(text) || isUnloadNoise(page, text)) return;
    const source = message.location().url;
    if (isAllowed(page, text, source)) return;
    problems.push({ page: page.url(), kind: "console", text, source });
  });
  page.on("pageerror", (error) => {
    const text = String(error?.message ?? error);
    if (isCancelledFetchPageError(text) || isUnloadNoise(page, text)) return;
    if (isAllowed(page, text)) return;
    problems.push({ page: page.url(), kind: "pageerror", text });
  });
}

function watchContext(context: BrowserContext, problems: Problem[]) {
  for (const page of context.pages()) watch(page, problems);
  context.on("page", (page) => watch(page, problems));
}

export const test = base.extend<{ browserDiagnostics: undefined }>({
  browserDiagnostics: [
    async ({ context, browser }, use) => {
      const problems: Problem[] = [];
      watchContext(context, problems);
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (...args) => {
        const created = await newContext(...args);
        watchContext(created, problems);
        return created;
      };
      await use(undefined);
      browser.newContext = newContext;
      expect(
        problems,
        "browser console errors and page errors during the test",
      ).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
