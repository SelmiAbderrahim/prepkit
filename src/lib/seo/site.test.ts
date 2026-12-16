import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("PrepKit runtime site identity", () => {
  it("derives the canonical origin from NEXT_PUBLIC_APP_URL", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://canonical.example.test");
    vi.resetModules();
    const { absoluteSiteUrl, siteConfig } = await import("./site");

    expect(siteConfig.name).toBe("PrepKit");
    expect(siteConfig.url).toBe("https://canonical.example.test");
    expect(absoluteSiteUrl("/ar/search")).toBe(
      "https://canonical.example.test/ar/search",
    );
  });

  it("normalizes only the joining slash and retains all eight locale directions", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://origin.example.test/");
    vi.resetModules();
    const { absoluteSiteUrl, siteConfig } = await import("./site");

    expect(absoluteSiteUrl("/en")).toBe("https://origin.example.test/en");
    expect(siteConfig.locales).toEqual([
      "en",
      "es",
      "fr",
      "de",
      "ar",
      "ru",
      "zh",
      "ja",
    ]);
    expect(siteConfig.localeConfigs.ar.dir).toBe("rtl");
    expect(siteConfig.localeConfigs.en.dir).toBe("ltr");
  });
});
