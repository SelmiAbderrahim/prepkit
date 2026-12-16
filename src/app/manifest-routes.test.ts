import { describe, expect, it } from "vitest";

import { GET as localizedManifest } from "./[locale]/manifest.webmanifest/route";
import { GET as rootManifest } from "./site.webmanifest/route";

describe("PrepKit web manifests", () => {
  it.each([
    ["en", "ltr"],
    ["es", "ltr"],
    ["fr", "ltr"],
    ["de", "ltr"],
    ["ar", "rtl"],
    ["ru", "ltr"],
    ["zh", "ltr"],
    ["ja", "ltr"],
  ] as const)("serves localized %s install chrome", async (locale, dir) => {
    const response = await localizedManifest(
      new Request("https://example.test"),
      {
        params: Promise.resolve({ locale }),
      },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("max-age=3600");
    expect(await response.json()).toMatchObject({
      name: "PrepKit",
      lang: locale,
      dir,
      start_url: `/${locale}`,
      icons: expect.arrayContaining([
        expect.objectContaining({ src: "/brand/prepkit/app-192.png" }),
      ]),
    });
  });

  it("rejects unknown locales and keeps the root fallback English", async () => {
    const missing = await localizedManifest(
      new Request("https://example.test"),
      { params: Promise.resolve({ locale: "xx" }) },
    );
    expect(missing.status).toBe(404);
    expect(await rootManifest().json()).toMatchObject({
      lang: "en",
      dir: "ltr",
      start_url: "/en",
    });
  });
});
