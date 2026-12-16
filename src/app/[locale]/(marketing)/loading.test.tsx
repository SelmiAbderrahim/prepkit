import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => `ui.${key}`,
}));

import MarketingLoading from "./loading";

it("renders the localized loading status", async () => {
  const html = renderToStaticMarkup(await MarketingLoading());
  expect(html).toContain('role="status"');
  expect(html).toContain('aria-label="ui.loading"');
});
