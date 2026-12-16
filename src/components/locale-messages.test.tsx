import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getNow: async () => new Date("2026-09-27T12:00:00.000Z"),
  getTimeZone: async () => "UTC",
}));
vi.mock("./providers", () => ({
  ClientMessages: ({ children, ...props }: Record<string, unknown>) => (
    <section data-context={JSON.stringify(props)}>
      {children as React.ReactNode}
    </section>
  ),
}));

import { LocaleMessages } from "./locale-messages";

describe("LocaleMessages", () => {
  it("passes deterministic request time and zone into its client boundary", async () => {
    const html = renderToStaticMarkup(
      await LocaleMessages({
        locale: "ar",
        messages: { common: { ok: "حسنًا" } },
        children: <span>child</span>,
      }),
    );
    expect(html).toContain("2026-09-27T12:00:00.000Z");
    expect(html).toContain("UTC");
    expect(html).toContain("child");
  });
});
