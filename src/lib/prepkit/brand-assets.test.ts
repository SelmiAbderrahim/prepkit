import { describe, expect, it, vi } from "vitest";

vi.mock("../../../public/brand/manifest.json", () => ({
  default: {
    assets: [
      {
        id: "hero",
        status: "ready",
        files: [
          {
            path: "public/brand/prepkit/hero-light-ltr.avif",
            width: 1200,
            height: 900,
            format: "avif",
            theme: "light",
            direction: "ltr",
            dominantColor: "#f5f5f0",
          },
          {
            path: "public/brand/prepkit/hero-light-ltr-mobile.webp",
            width: 600,
            height: 900,
            format: "webp",
            theme: "light",
            direction: "ltr",
          },
          {
            path: "public/brand/prepkit/hero-dark-rtl.webp",
            width: 1400,
            height: 900,
            format: "webp",
            theme: "dark",
            direction: "rtl",
            dominantColor: "#101820",
          },
          {
            path: "public/brand/prepkit/hero-dark-neutral.avif",
            width: 1000,
            height: 700,
            format: "avif",
            theme: "dark",
            direction: "neutral",
          },
        ],
      },
      {
        id: "deferred",
        status: "deferred",
        files: [
          {
            path: "public/brand/prepkit/not-served.png",
            width: 1,
            height: 1,
            format: "png",
            theme: "light",
            direction: "neutral",
          },
        ],
      },
      {
        id: "mark-light",
        status: "ready",
        files: [
          {
            path: "public/brand/prepkit/mark.svg",
            width: 32,
            height: 32,
            format: "svg",
            theme: "light",
            direction: "neutral",
          },
        ],
      },
      {
        id: "app-512",
        status: "ready",
        files: [
          {
            path: "public/brand/prepkit/app.png",
            width: 512,
            height: 512,
            format: "png",
            theme: "light",
            direction: "neutral",
          },
        ],
      },
    ],
  },
}));

import {
  brandAssetFiles,
  brandAssetReady,
  brandLogoSrc,
  brandMarkSrc,
  heroArtFor,
  placeholderDataUrl,
} from "./brand-assets";

describe("landing brand asset delivery", () => {
  it("serves only ready manifest entries and converts public paths", () => {
    expect(brandAssetReady("hero")).toBe(true);
    expect(brandAssetFiles("deferred")).toEqual([]);
    expect(brandAssetFiles("missing")).toEqual([]);
    expect(brandMarkSrc("dark")).toBe("/brand/prepkit/mark.svg");
    expect(brandLogoSrc()).toBe("/brand/prepkit/app.png");
  });

  it("selects theme and direction variants without crossing art direction", () => {
    expect(heroArtFor("light", "ltr")?.desktop.avif?.src).toBe(
      "/brand/prepkit/hero-light-ltr.avif",
    );
    expect(heroArtFor("light", "ltr")?.mobile.webp?.src).toContain("mobile");
    const rtlDark = heroArtFor("dark", "rtl");
    expect(rtlDark?.desktop.webp?.src).toContain("dark-rtl");
    expect(rtlDark?.desktop.avif?.src).toContain("dark-neutral");
    expect(heroArtFor("light", "rtl")).toBeNull();
  });

  it("creates a deterministic encoded placeholder from manifest color", () => {
    expect(placeholderDataUrl({ dominantColor: "#101820" })).toContain(
      "%23101820",
    );
    expect(placeholderDataUrl({})).toContain("hsl(210%2C20%25%2C98%25)");
  });
});
