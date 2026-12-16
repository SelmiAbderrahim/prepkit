// @vitest-environment node
import type React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const requestHeaders = vi.hoisted(() => ({ current: new Headers() }));
const viewer = vi.hoisted(() => ({
  current: { status: "anonymous", expired: false } as Record<string, unknown>,
}));

vi.mock("../styles/globals.css", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => requestHeaders.current,
}));
vi.mock("next-intl/server", () => ({
  getTranslations:
    async ({ locale, namespace }: { locale: string; namespace: string }) =>
    (key: string) =>
      `${locale}:${namespace}.${key}`,
  getMessages: async () => ({}),
  setRequestLocale: () => undefined,
}));
vi.mock("@/lib/fonts", () => ({ uiFont: { variable: "font-ui-var" } }));
vi.mock("@/components/locale-messages", () => ({
  LocaleMessages: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/components/providers", () => ({
  Providers: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/server/prepkit/shell-viewer", () => ({
  getShellViewer: async () => viewer.current,
}));
vi.mock("@/components/prepkit/shell/public-header", () => ({
  PublicHeader: async () => <header data-shell-header />,
}));
vi.mock("@/components/prepkit/shell/slim-footer", () => ({
  SlimFooter: async () => <footer data-shell-footer />,
}));
vi.mock("@/components/prepkit/search-bar", () => ({
  SearchBar: async ({ locale, id }: { locale: string; id: string }) => (
    <form role="search" data-locale={locale} id={id} />
  ),
}));

import { PREPKIT_PATH_HEADER } from "@/lib/prepkit/request-path";
import GlobalNotFound, { generateMetadata } from "./global-not-found";

describe("unmatched-URL 404 document (prompt 43 placement row, prompt 58)", () => {
  it.each([
    ["/ar/p58-missing", "ar", "rtl"],
    ["/en/p58-missing", "en", "ltr"],
    ["/anything.txt", "en", "ltr"],
  ] as const)(
    "renders %s with search recovery and Contact, Privacy and Terms links",
    async (path, locale, direction) => {
      requestHeaders.current = new Headers({ [PREPKIT_PATH_HEADER]: path });
      const html = renderToStaticMarkup(await GlobalNotFound());
      expect(html).toContain(`lang="${locale}"`);
      expect(html).toContain(`dir="${direction}"`);
      expect(html.match(/<h1/g)).toHaveLength(1);
      expect(html).toContain('role="search"');
      expect(html).toContain(`href="/${locale}/browse"`);
      for (const slug of ["contact", "privacy", "terms"]) {
        expect(html).toContain(`href="/${locale}/legal/${slug}"`);
        expect(html).toContain(`${locale}:prepkit.legal.pages.${slug}.title`);
      }
      expect(html).toContain('data-legal-placement="links"');
      // Same document shell as every other page: UI font, header, footer.
      expect(html).toContain('class="font-ui-var"');
      expect(html).toContain("data-shell-header");
      expect(html).toContain("data-shell-footer");
      expect(html).toContain(`href="/${locale}"`);
    },
  );

  it.each([
    ["anonymous", { status: "anonymous", expired: false }, "/en", "home"],
    [
      "signed-in",
      {
        status: "member",
        userId: "fixture",
        email: "",
        name: "",
        role: "user",
      },
      "/en/member",
      "account",
    ],
  ] as const)(
    "offers exactly one primary and one secondary action when %s (P2-25)",
    async (_label, state, primaryHref, primaryKey) => {
      viewer.current = state;
      requestHeaders.current = new Headers({
        [PREPKIT_PATH_HEADER]: "/en/p62-missing",
      });
      const html = renderToStaticMarkup(await GlobalNotFound());
      const ctas = [...html.matchAll(/<a [^>]*data-not-found-cta="(\w+)"/g)];
      expect(ctas.map((match) => match[1])).toEqual(["primary", "secondary"]);
      expect(html).toMatch(
        new RegExp(
          `href="${primaryHref}"[^>]*data-not-found-cta="primary">en:prepkit\\.shell\\.notFound\\.${primaryKey}<`,
        ),
      );
      expect(html).toContain("en:prepkit.shell.notFound.browse");
      expect(html).not.toContain("notFound.startFree");
      viewer.current = { status: "anonymous", expired: false };
    },
  );

  it("stays out of the index with the one localized 404 title (prompt 70 P3-7)", async () => {
    requestHeaders.current = new Headers({
      [PREPKIT_PATH_HEADER]: "/ar/p70-missing",
    });
    const metadata = await generateMetadata();
    expect(metadata.robots).toEqual({ index: false, follow: true });
    expect(metadata.title).toEqual({
      absolute: "ar:prepkit.shell.notFound.title · PrepKit",
    });
  });
});
