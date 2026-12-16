// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { Locale } from "@/lib/i18n/config";

import {
  renderNewsletterConfirmation,
  renderNewsletterIssue,
  renderNewsletterUnsubscribed,
} from "./newsletter";

const locales: Locale[] = ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"];

describe("newsletter transactional templates", () => {
  it.each(locales)(
    "renders confirmation links and plain text in %s",
    (locale) => {
      const rendered = renderNewsletterConfirmation({
        locale,
        confirmUrl: "https://prepkit.example/confirm#token=synthetic",
        manageUrl: "https://prepkit.example/preferences#token=synthetic",
        unsubscribeUrl: "https://prepkit.example/unsubscribe#token=synthetic",
      });
      expect(rendered.subject).not.toBe("");
      expect(rendered.html).toContain("confirm#token=synthetic");
      expect(rendered.html).toContain("preferences#token=synthetic");
      expect(rendered.html).toContain("unsubscribe#token=synthetic");
      expect(rendered.text).toContain("confirm#token=synthetic");
      expect(rendered.text).toContain("unsubscribe#token=synthetic");
      expect(rendered.html).toContain(
        `dir="${locale === "ar" ? "rtl" : "ltr"}"`,
      );
      expect(rendered.html).not.toContain("subscriber count");
    },
  );

  it.each(locales)(
    "renders a localized unsubscribe receipt in %s",
    (locale) => {
      const rendered = renderNewsletterUnsubscribed({
        locale,
        subscribeUrl: `https://prepkit.example/${locale}/newsletter`,
      });
      expect(rendered.subject).not.toBe("");
      expect(rendered.html).toContain(`/${locale}/newsletter`);
      expect(rendered.text).toContain(`/${locale}/newsletter`);
    },
  );

  it.each(locales)(
    "keeps the issue sponsor slot absent until real data exists in %s",
    (locale) => {
      const base = {
        locale,
        subject: "Synthetic issue",
        preheader: "Reviewed fixture",
        heading: "This week",
        intro: "Original fixture copy.",
        items: [
          {
            title: "Synthetic resource",
            url: "https://resource.example.invalid",
            note: "A short original note.",
          },
        ],
        manageUrl: "https://prepkit.example/preferences#token=synthetic",
        unsubscribeUrl: "https://prepkit.example/unsubscribe#token=synthetic",
      };
      const without = renderNewsletterIssue({ ...base, sponsor: null });
      expect(without.html).not.toContain("sponsor.example.invalid");
      expect(without.text).not.toContain("sponsor.example.invalid");
      const withSponsor = renderNewsletterIssue({
        ...base,
        sponsor: {
          name: "Synthetic sponsor",
          url: "https://sponsor.example.invalid",
          disclosure: "Paid placement from a synthetic fixture.",
        },
      });
      for (const output of [withSponsor.html, withSponsor.text]) {
        expect(output).toContain("Synthetic sponsor");
        expect(output).toContain("sponsor.example.invalid");
        expect(output).toContain("Paid placement from a synthetic fixture.");
        expect(output).toContain("unsubscribe#token=synthetic");
      }
    },
  );

  it("escapes all admin-entered and editorial HTML", () => {
    const rendered = renderNewsletterIssue({
      locale: "en",
      subject: "Synthetic",
      preheader: "Synthetic",
      heading: "<script>heading</script>",
      intro: "<b>intro</b>",
      items: [
        {
          title: '<img src=x onerror="bad">',
          url: 'https://example.invalid/?x="bad"&y=1',
          note: "<script>note</script>",
        },
      ],
      sponsor: {
        name: "<b>sponsor</b>",
        url: 'https://sponsor.example.invalid/?x="bad"&y=1',
        disclosure: "<script>disclosure</script>",
      },
      manageUrl: "https://prepkit.example/manage?a=1&b=2",
      unsubscribeUrl: "https://prepkit.example/unsubscribe?a=1&b=2",
    });
    expect(rendered.html).not.toContain("<script>heading</script>");
    expect(rendered.html).not.toContain("<b>sponsor</b>");
    expect(rendered.html).toContain("&lt;script&gt;heading&lt;/script&gt;");
    expect(rendered.html).toContain("&amp;y=1");
  });
});
