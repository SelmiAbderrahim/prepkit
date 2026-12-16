import { describe, expect, it } from "vitest";

import { renderMagicLink } from "./magic-link";

describe("renderMagicLink", () => {
  it("renders sign-in link content for every locale", () => {
    for (const locale of [
      "en",
      "es",
      "fr",
      "de",
      "ar",
      "ru",
      "zh",
      "ja",
    ] as const) {
      const out = renderMagicLink({
        locale,
        signInUrl: "https://app.test/login?token=t",
      });
      expect(out.subject.length).toBeGreaterThan(0);
      expect(out.html).toContain("https://app.test/login?token=t");
      expect(out.text).toContain("https://app.test/login?token=t");
    }
  });

  it("escapes HTML in the sign-in URL", () => {
    const out = renderMagicLink({
      locale: "en",
      signInUrl: "https://app.test/sign-in?token=<script>",
    });
    expect(out.html).not.toContain("<script>");
    expect(out.html).toContain("&lt;script&gt;");
  });

  it("uses dir=rtl only for Arabic", () => {
    const en = renderMagicLink({ locale: "en", signInUrl: "https://x" });
    const ar = renderMagicLink({ locale: "ar", signInUrl: "https://x" });
    expect(en.html).toContain('dir="ltr"');
    expect(ar.html).toContain('dir="rtl"');
  });
});
