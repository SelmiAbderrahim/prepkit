import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  calls: [] as { element: unknown; options: unknown }[],
  failNext: false,
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations:
    async ({ locale }: { locale: string }) =>
    (key: string) =>
      `${locale}:${key}`,
}));
vi.mock("@/lib/seo/og", () => ({
  ARABIC_FONT_FAMILY: "Cairo",
  loadGoogleFont: vi.fn(async (name: string) => [
    { name, data: new ArrayBuffer(1), weight: 400, style: "normal" },
  ]),
}));
vi.mock("next/og", () => ({
  ImageResponse: class extends Response {
    constructor(element: unknown, options: unknown) {
      if (mocks.failNext) {
        mocks.failNext = false;
        throw new Error("synthetic shaping failure");
      }
      mocks.calls.push({ element, options });
      super(new Uint8Array([137, 80, 78, 71]), {
        headers: { "content-type": "image/png" },
      });
    }
  },
}));

import { GET } from "./route";

beforeEach(() => {
  mocks.calls.length = 0;
  mocks.failNext = false;
});

describe("landing Open Graph route", () => {
  it.each(["en", "es", "fr", "de", "ar", "ru", "zh", "ja"])(
    "renders a cacheable localized PNG card for %s",
    async (locale) => {
      const response = await GET(
        new Request(`https://example.invalid/${locale}/og`),
        {
          params: Promise.resolve({ locale }),
        },
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/png");
      expect(response.headers.get("cache-control")).toContain("immutable");
      expect(mocks.calls[0]?.options).toMatchObject({
        width: 1200,
        height: 630,
      });
      expect(JSON.stringify(mocks.calls[0]?.element)).toContain(
        `${locale}:meta.ogTitle`,
      );
      if (locale === "ar")
        expect(JSON.stringify(mocks.calls[0]?.element)).toContain('"rtl":true');
      // Inter, plus the script face for ar/zh/ja.
      const fonts = (mocks.calls[0]?.options as { fonts?: { name: string }[] })
        .fonts;
      expect(fonts?.map((font) => font.name)).toEqual(
        locale === "ar"
          ? ["Inter", "Cairo"]
          : locale === "zh"
            ? ["Inter", "Noto Sans SC"]
            : locale === "ja"
              ? ["Inter", "Noto Sans JP"]
              : ["Inter"],
      );
    },
  );

  it("returns the text-free brand card when localized shaping fails", async () => {
    mocks.failNext = true;
    const response = await GET(new Request("https://example.invalid/ar/og"), {
      params: Promise.resolve({ locale: "ar" }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(JSON.stringify(mocks.calls.at(-1)?.element)).not.toContain(
      "meta.ogTitle",
    );
  });
});
