import { EDITORIAL_LOCALES } from "@/lib/prepkit/listing-editorial";
import { render, screen } from "@testing-library/react";
import { renderToReadableStream } from "react-dom/server.browser";
import { expect, it, vi } from "vitest";
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));
vi.mock("@/server/prepkit/study-links", () => ({
  readStudyLinks: async () => [
    {
      path: "/listings/example",
      title: "Example resource",
      rule: "reviewed-question-resource",
      basis: "reviewed topic",
    },
  ],
  readStudyOrdering: async () => [
    {
      level: "early-career",
      ordered: [{ path: "/listings/example", title: "Example resource" }],
    },
  ],
}));
import { StudyLinks, StudyOrdering } from "./study-links";
it("renders localized paths, source-language titles, basis and ordered advice", async () => {
  const node = (
    <>
      {await StudyLinks({ locale: "ar", identity: "question:example" })}
      {await StudyOrdering({ locale: "ar", pageId: "best-example" })}
    </>
  );
  const stream = await renderToReadableStream(node);
  await stream.allReady;
  const html = await new Response(stream).text();
  expect(html).toContain('href="/ar/listings/example"');
  expect(html).toContain('lang="en"');
  expect(html).toContain("rules.reviewed-question-resource");
  expect(html).toContain("levels.early-career");
  expect(html).toContain("<ol");
});

it.each(EDITORIAL_LOCALES)(
  "keeps %s chrome direction and English source titles explicit in SSR",
  async (locale) => {
    const dir = locale === "ar" ? "rtl" : "ltr";
    const node = (
      <div lang={locale} dir={dir}>
        {await StudyLinks({ locale, identity: "question:example" })}
        {await StudyOrdering({ locale, pageId: "best-example" })}
      </div>
    );
    const stream = await renderToReadableStream(node);
    await stream.allReady;
    const html = await new Response(stream).text();
    expect(html).toContain(`lang="${locale}" dir="${dir}"`);
    expect(html).toContain(`href="/${locale}/listings/example"`);
    expect(html).toContain('<bdi lang="en">Example resource</bdi>');
    expect(html).toContain("min-h-11");
    expect(html).not.toContain('tabindex="-1"');
  },
);

it("keeps every study destination in the native keyboard focus order", async () => {
  render(
    <>
      {await StudyLinks({ locale: "en", identity: "question:example" })}
      {await StudyOrdering({ locale: "en", pageId: "best-example" })}
    </>,
  );
  const links = screen.getAllByRole("link", { name: "Example resource" });
  expect(links).toHaveLength(2);
  for (const link of links) {
    link.focus();
    expect(document.activeElement).toBe(link);
    expect(link).not.toHaveAttribute("tabindex", "-1");
  }
});
