import { render, screen, within } from "@testing-library/react";
import type React from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    prefetch?: boolean;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { breadcrumbJsonLd } from "@/lib/seo/jsonld";

import { Breadcrumb } from "./breadcrumb";

const items = [
  { name: "PrepKit", url: "/en" },
  { name: "Legal", url: "/en/legal" },
  { name: "Privacy policy", url: "/en/legal/privacy" },
];

describe("Breadcrumb (SF.8)", () => {
  it("names the landmark, links every step but the current page", () => {
    render(<Breadcrumb label="Breadcrumb" items={items} />);
    const nav = screen.getByRole("navigation", { name: "Breadcrumb" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/en",
      "/en/legal",
    ]);
    for (const link of links) expect(link).toHaveClass("min-h-11", "min-w-11");
    const current = within(nav).getByText("Privacy policy");
    expect(current).toHaveAttribute("aria-current", "page");
    expect(current.tagName).toBe("SPAN");
    expect(within(nav).getAllByRole("listitem")).toHaveLength(3);
  });

  it("draws one decorative separator between steps, mirrored in RTL", () => {
    const { container } = render(
      <div dir="rtl" lang="ar">
        <Breadcrumb
          label="مسار التنقل"
          items={[
            { name: "PrepKit", url: "/ar" },
            { name: "Two Sum", url: "/ar/questions/two-sum", lang: "en" },
          ]}
        />
      </div>,
    );
    const separators = container.querySelectorAll(
      "[data-breadcrumb-separator]",
    );
    expect(separators).toHaveLength(1);
    expect(separators[0]).toHaveAttribute("aria-hidden", "true");
    expect(separators[0]).toHaveClass("rtl:rotate-180");
    const current = screen.getByText("Two Sum");
    expect(current).toHaveAttribute("lang", "en");
    expect(current).toHaveAttribute("dir", "auto");
    expect(container.innerHTML).not.toMatch(
      /\b(?:ml|mr|pl|pr|left|right|text-left|text-right)-/,
    );
  });

  it("emits the matching BreadcrumbList only when asked", () => {
    const { container, rerender } = render(
      <Breadcrumb label="Breadcrumb" items={items} />,
    );
    expect(container.querySelector("script")).toBeNull();
    rerender(
      <Breadcrumb
        label="Breadcrumb"
        jsonLd
        items={items.map((item) => ({ ...item, lang: "en" }))}
      />,
    );
    const script = container.querySelector(
      'script[type="application/ld+json"]',
    );
    expect(JSON.parse(script?.innerHTML ?? "null")).toEqual(
      JSON.parse(JSON.stringify(breadcrumbJsonLd(items))),
    );
  });

  it("renders nothing for an empty trail", () => {
    const { container } = render(<Breadcrumb label="Breadcrumb" items={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
