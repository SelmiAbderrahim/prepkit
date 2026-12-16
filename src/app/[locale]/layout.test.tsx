import { type ReactElement, type ReactNode, isValidElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Providers } from "@/components/providers";
import { NONCE_HEADER } from "@/lib/security/csp";
import { siteConfig } from "@/lib/seo/site";

/**
 * Mutable state the module mocks read. `vi.hoisted` because `vi.mock`
 * factories are hoisted above every other statement in the file.
 */
const state = vi.hoisted(() => ({
  requestHeaders: {} as Record<string, string>,
}));

// `next/font/google` only resolves inside a Next build.
vi.mock("next/font/google", () => ({
  Inter: () => ({ variable: "font-ui", className: "font-ui" }),
  Noto_Sans_Arabic: () => ({
    variable: "font-arabic",
    className: "font-arabic",
  }),
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(state.requestHeaders),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: () => {},
  getMessages: async () => ({}),
}));

import LocaleLayout, { generateStaticParams } from "./layout";

/** Depth-first walk over a rendered element tree. */
function* walk(node: ReactNode): Generator<ReactElement> {
  if (Array.isArray(node)) {
    for (const child of node) yield* walk(child as ReactNode);
    return;
  }
  if (!isValidElement(node)) return;
  yield node;
  yield* walk((node.props as { children?: ReactNode }).children);
}

async function renderLayout(locale = "en") {
  const tree = await LocaleLayout({
    children: null,
    params: Promise.resolve({ locale }),
  });
  return [...walk(tree)];
}

function findByType(elements: ReactElement[], type: unknown) {
  return elements.find((element) => element.type === type);
}

beforeEach(() => {
  state.requestHeaders = { [NONCE_HEADER]: "TESTnonce0123456789ab==" };
});

describe("LocaleLayout", () => {
  it("passes the CSP nonce to the theme script", async () => {
    const elements = await renderLayout();

    // `next-themes` writes the theme class before first paint from its own
    // inline script, the one script in the tree Next does not stamp.
    expect(findByType(elements, Providers)?.props).toMatchObject({
      nonce: "TESTnonce0123456789ab==",
    });
  });

  it("degrades to an un-nonced tree when the header is missing", async () => {
    // Only reachable if the middleware `matcher` stops covering a route.
    // `undefined` (not the string "null") keeps React from emitting a
    // `nonce="null"` attribute that matches no policy.
    state.requestHeaders = {};

    expect(findByType(await renderLayout(), Providers)?.props).toMatchObject({
      nonce: undefined,
    });
  });

  it("still enumerates a param for all 8 locales", async () => {
    // The nonce pins these routes to dynamic rendering, but the param list is
    // what keeps `[locale]` a known, crawlable set rather than open-ended.
    expect(generateStaticParams()).toEqual(
      siteConfig.locales.map((locale) => ({ locale })),
    );
    expect(siteConfig.locales).toHaveLength(8);
  });

  it("keeps lang and dir per locale, Arabic included", async () => {
    const [ltr] = await renderLayout("en");
    const [rtl] = await renderLayout("ar");

    expect(ltr?.props).toMatchObject({ lang: "en", dir: "ltr" });
    expect(rtl?.props).toMatchObject({ lang: "ar", dir: "rtl" });
  });

  it("fails closed with a 404 for an unknown locale", async () => {
    await expect(renderLayout("invalid")).rejects.toThrow(
      "NEXT_HTTP_ERROR_FALLBACK;404",
    );
  });
});
