import { describe, expect, it } from "vitest";

import {
  BADGE_HEIGHT,
  BADGE_WIDTH,
  NEWSLETTER_CONFIRM_TTL_MS,
  NEWSLETTER_CONSENT_VERSION,
  badgeSnippet,
  newsletterPreferencesInput,
  newsletterSubscribeInput,
  newsletterTokenInput,
} from "./growth";

describe("newsletter and growth input contracts", () => {
  it("normalizes an explicit-consent subscription and rejects unknown or absent consent", () => {
    expect(
      newsletterSubscribeInput.parse({
        email: " TEST@EXAMPLE.INVALID ",
        locale: "ar",
        surface: "detail",
        consent: true,
      }),
    ).toEqual({
      email: "test@example.invalid",
      locale: "ar",
      surface: "detail",
      consent: true,
    });
    for (const invalid of [
      { email: "bad", locale: "en", surface: "home", consent: true },
      {
        email: "x@example.invalid",
        locale: "xx",
        surface: "home",
        consent: true,
      },
      {
        email: "x@example.invalid",
        locale: "en",
        surface: "home",
        consent: false,
      },
      {
        email: "x@example.invalid",
        locale: "en",
        surface: "home",
        consent: true,
        extra: true,
      },
    ]) {
      expect(newsletterSubscribeInput.safeParse(invalid).success).toBe(false);
    }
    expect(NEWSLETTER_CONSENT_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(NEWSLETTER_CONFIRM_TTL_MS).toBe(48 * 60 * 60 * 1000);
  });

  it("bounds tokens and frequencies", () => {
    const token = "x".repeat(20);
    expect(newsletterTokenInput.parse({ token })).toEqual({ token });
    expect(
      newsletterPreferencesInput.parse({ token, frequency: "monthly" }),
    ).toEqual({ token, frequency: "monthly" });
    expect(newsletterTokenInput.safeParse({ token: "short" }).success).toBe(
      false,
    );
    expect(
      newsletterPreferencesInput.safeParse({ token, frequency: "daily" })
        .success,
    ).toBe(false);
  });
});

describe("badge snippet rendering", () => {
  it.each(["light", "dark"] as const)(
    "renders an accessible %s do-follow snippet",
    (theme) => {
      const html = badgeSnippet({
        appUrl: "https://prepkit.example///",
        locale: "ar",
        slug: "fixture slug/one",
        theme,
        alt: 'Listed & verified <badge> "alt"',
      });
      expect(html).toContain("data-prepkit-badge");
      expect(html).toContain(
        `href="https://prepkit.example/ar/listings/fixture%20slug%2Fone"`,
      );
      expect(html).toContain(`theme=${theme}&amp;locale=ar`);
      expect(html).toContain(
        "Listed &amp; verified &lt;badge&gt; &quot;alt&quot;",
      );
      expect(html).toContain(`width="${BADGE_WIDTH}" height="${BADGE_HEIGHT}"`);
      expect(html).not.toMatch(/rel=["'][^"']*nofollow/i);
    },
  );
});
