// @vitest-environment node
import { describe, expect, it } from "vitest";

import { badgeResponse, renderBadgeSvg } from "./badge-image";

describe("localized badge image", () => {
  it.each([
    ["light", false, "start", "12"],
    ["dark", true, "end", "156"],
  ] as const)("renders %s with RTL=%s", (theme, rtl, anchor, markX) => {
    const svg = renderBadgeSvg({
      theme,
      listedOn: "Listed & <ready>",
      alt: 'Badge "description"',
      rtl,
      lang: rtl ? "ar" : "en",
    });
    expect(svg).toContain(`text-anchor="${anchor}"`);
    expect(svg).toContain(`rect x="${markX}" y="10"`);
    expect(svg).toContain("Listed &amp; &lt;ready&gt;");
    expect(svg).toContain("Badge &quot;description&quot;");
    expect(svg).toContain(`lang="${rtl ? "ar" : "en"}"`);
    expect(svg).toContain(theme === "dark" ? "#18181b" : "#ffffff");
    expect(svg.includes(' direction="rtl"')).toBe(rtl);
  });

  it("serves light fallback and Arabic dark SVG with public security headers", async () => {
    const fallback = badgeResponse(
      new Request(
        "https://prepkit.example/api/prepkit/badge?theme=unknown&locale=xx",
      ),
    );
    expect(fallback.headers.get("content-type")).toContain("image/svg+xml");
    expect(fallback.headers.get("cache-control")).toContain("s-maxage=604800");
    expect(fallback.headers.get("cross-origin-resource-policy")).toBe(
      "cross-origin",
    );
    expect(fallback.headers.get("content-security-policy")).toBe(
      "default-src 'none'; style-src 'unsafe-inline'",
    );
    expect(await fallback.text()).toContain('lang="en"');
    const noTheme = badgeResponse(
      new Request("https://prepkit.example/api/prepkit/badge"),
    );
    expect(await noTheme.text()).toContain("#ffffff");

    const arabic = badgeResponse(
      new Request(
        "https://prepkit.example/api/prepkit/badge?theme=dark&locale=ar",
      ),
    );
    const body = await arabic.text();
    expect(body).toContain('direction="rtl"');
    expect(body).toContain('lang="ar"');
    expect(arabic.headers.get("x-content-type-options")).toBe("nosniff");
  });
});
