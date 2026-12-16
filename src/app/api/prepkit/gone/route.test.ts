// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations:
    async ({ locale }: { locale: string }) =>
    (key: string) =>
      `${locale}:${key}`,
}));

import { PREPKIT_HTTP_STATUS_HEADER } from "@/lib/prepkit/request-path";
import { GET } from "./route";

describe("localized terminal SEO responses", () => {
  it.each([
    ["404", 404, "ar", "rtl", "shell.boundary.notFoundTitle"],
    ["410", 410, "en", "ltr", "seo.removedTitle"],
  ] as const)(
    "renders a real %s response with noindex, one H1 and search recovery",
    async (hint, status, locale, direction, titleKey) => {
      const response = await GET(
        new Request(`http://localhost/${locale}/missing`, {
          headers: { [PREPKIT_HTTP_STATUS_HEADER]: hint },
        }),
      );
      const html = await response.text();
      expect(response.status).toBe(status);
      expect(response.headers.get("x-robots-tag")).toBe("noindex");
      expect(html).toContain(`lang=\"${locale}\" dir=\"${direction}\"`);
      expect(html.match(/<h1>/g)).toHaveLength(1);
      expect(html).toContain(`${locale}:${titleKey}`);
      expect(html).toContain('form role="search"');
      expect(html).toContain(`action=\"/${locale}/search\"`);
      // Prompt 43 placement matrix, 404 row (regression found in prompt 58).
      for (const slug of ["contact", "privacy", "terms"]) {
        expect(html).toContain(`href=\"/${locale}/legal/${slug}\"`);
        expect(html).toContain(`${locale}:legal.pages.${slug}.title`);
      }
      expect(html).toContain('data-legal-placement="links"');
      // Prompt 61 P4.5: a slim footer with every policy and every language.
      const footer = html.slice(html.indexOf("<footer data-pk-slim-footer>"));
      expect(footer).toContain(`href=\"/${locale}/legal\"`);
      for (const code of ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"])
        expect(footer).toContain(`href=\"/${code}\" lang=`);
      expect(footer).toContain('aria-current="true"');
    },
  );
});
