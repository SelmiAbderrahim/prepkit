import { render, screen } from "@testing-library/react";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ index: vi.fn() }));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string) =>
      `${namespace}.${key}`,
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
  }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/server/prepkit/directory-pages", () => ({
  directoryIndex: mocks.index,
}));
vi.mock("@/components/prepkit/directory-discovery", () => ({
  DirectorySearch: () => <form role="search" />,
  FeaturedCategories: () => <section>categories</section>,
  LatestApprovedListings: () => <section>latest</section>,
}));

import Browse, { generateMetadata } from "./page";

beforeEach(() => vi.clearAllMocks());

describe("browse route", () => {
  it("renders localized metadata, breadcrumb JSON-LD and qualified internal links", async () => {
    mocks.index.mockResolvedValue([
      {
        family: "topic",
        slug: "graphs",
        editorial: { copies: { ar: { title: "الرسوم البيانية" } } },
      },
    ]);
    const metadata = await generateMetadata({
      params: Promise.resolve({ locale: "ar" }),
    });
    expect(metadata.alternates?.canonical).toMatch(/\/ar\/browse$/);
    const { container } = render(
      await Browse({ params: Promise.resolve({ locale: "ar" }) }),
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "browse",
    );
    expect(
      screen.getByRole("link", { name: "الرسوم البيانية" }),
    ).toHaveAttribute("href", "/ar/topics/graphs");
    expect(container.innerHTML).toContain('"@type":"BreadcrumbList"');
  });

  it("omits the programmatic navigation when no page qualifies", async () => {
    mocks.index.mockResolvedValue([]);
    render(await Browse({ params: Promise.resolve({ locale: "en" }) }));
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});
