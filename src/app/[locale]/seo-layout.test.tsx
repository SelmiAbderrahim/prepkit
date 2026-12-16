import { describe, expect, it, vi } from "vitest";

vi.mock("next/font/google", () => ({
  Inter: () => ({ variable: "font-fixture" }),
  Noto_Sans_Arabic: () => ({ variable: "font-arabic-fixture" }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations:
    async ({ locale }: { locale: string }) =>
    (key: string) =>
      `${locale}:${key}`,
  getMessages: async () => ({}),
  setRequestLocale: vi.fn(),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("@/components/locale-messages", () => ({
  LocaleMessages: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/components/providers", () => ({
  Providers: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/lib/i18n/client-messages", () => ({
  prepkitClientMessages: () => ({}),
}));
vi.mock("@/lib/env", () => ({
  env: {
    PREPKIT_GOOGLE_SITE_VERIFICATION: "synthetic-google-verification",
    PREPKIT_BING_SITE_VERIFICATION: "synthetic-bing-verification",
  },
}));

import { generateMetadata, generateStaticParams, viewport } from "./layout";

describe("locale SEO layout metadata", () => {
  it.each(["en", "ar"] as const)(
    "uses the configured canonical origin, ownership tokens and reciprocal alternates for %s",
    async (locale) => {
      const metadata = await generateMetadata({
        params: Promise.resolve({ locale }),
      });
      expect(metadata.metadataBase?.href).toBe("http://localhost:3000/");
      expect(metadata.verification).toEqual({
        google: "synthetic-google-verification",
        other: { "msvalidate.01": "synthetic-bing-verification" },
      });
      expect(metadata.alternates?.canonical).toBe(`/${locale}`);
      expect(Object.keys(metadata.alternates?.languages ?? {})).toHaveLength(9);
      expect(metadata.openGraph).toMatchObject({
        locale: locale === "ar" ? "ar" : "en",
        url: "http://localhost:3000",
      });
    },
  );

  it("prebuilds exactly eight locales and retains viewport stability metadata", () => {
    expect(generateStaticParams()).toEqual([
      { locale: "en" },
      { locale: "es" },
      { locale: "fr" },
      { locale: "de" },
      { locale: "ar" },
      { locale: "ru" },
      { locale: "zh" },
      { locale: "ja" },
    ]);
    expect(viewport).toMatchObject({ width: "device-width", initialScale: 1 });
  });
});
