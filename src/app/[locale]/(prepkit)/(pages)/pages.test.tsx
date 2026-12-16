import type { ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server.browser";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  setRequestLocale: vi.fn(),
  metadata: vi.fn((input: Record<string, unknown>) => input),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: mocks.setRequestLocale,
  getTranslations: async ({
    locale,
    namespace,
  }: { locale: string; namespace: string }) =>
    Object.assign(
      (key: string, values?: Record<string, unknown>) =>
        `${locale}:${namespace}.${key}${values ? JSON.stringify(values) : ""}`,
      {
        rich: (
          key: string,
          tags: Record<string, (chunks: string) => ReactNode>,
        ) => (
          <>
            {`${locale}:${namespace}.${key} `}
            {Object.entries(tags).map(([tag, wrap]) => (
              <span key={tag}>{wrap(`${tag}-chunk`)}</span>
            ))}
          </>
        ),
      },
    ),
}));
vi.mock("@/lib/prepkit/metadata", () => ({ prepkitMetadata: mocks.metadata }));
vi.mock("@/components/seo/json-ld", () => ({
  JsonLd: ({ data }: { data: unknown }) => (
    <script type="application/ld+json">{JSON.stringify(data)}</script>
  ),
}));

import FaqPage, { generateMetadata as faqMetadata } from "./faq/page";

const params = (locale: string) => ({ params: Promise.resolve({ locale }) });

async function renderHtml(node: ReactNode) {
  const stream = await renderToReadableStream(node);
  await stream.allReady;
  return new Response(stream).text();
}

function jsonLdTypes(html: string) {
  return [
    ...html.matchAll(
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,
    ),
  ].map((match) => JSON.parse(match[1] ?? "{}")["@type"]);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("FAQ page", () => {
  it("build self-canonical public metadata per locale", async () => {
    await faqMetadata(params("ar"));
    expect(mocks.metadata).toHaveBeenCalledWith({
      locale: "ar",
      path: "/faq",
      title: "ar:prepkit.faqPage.meta.title",
      description: "ar:prepkit.faqPage.meta.description",
      visibility: "public",
    });
    expect(mocks.setRequestLocale).toHaveBeenCalledWith("ar");
  });

  it("renders every FAQ entry with matching FAQPage data", async () => {
    const html = await renderHtml(await FaqPage(params("en")));
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(jsonLdTypes(html)).toEqual(["FAQPage", "BreadcrumbList"]);
    expect(html).toContain("en:prepkit.landing.faq.items.whereFrom.q");
  });
});
