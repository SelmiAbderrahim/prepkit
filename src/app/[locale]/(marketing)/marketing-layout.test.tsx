import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  setRequestLocale: () => {},
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string) =>
      `${namespace}.${key}`,
}));
vi.mock("@/components/prepkit/shell/public-header", () => ({
  PublicHeader: ({ locale }: { locale: string }) => (
    <header data-testid="header" data-locale={locale} />
  ),
}));
vi.mock("@/components/prepkit/shell/public-footer", () => ({
  PublicFooter: ({ locale }: { locale: string }) => (
    <footer data-testid="footer" data-locale={locale} />
  ),
}));
vi.mock("@/components/prepkit/route-progress", () => ({
  RouteProgress: ({ label }: { label: string }) => (
    <div data-testid="progress">{label}</div>
  ),
}));

import LegalLayout from "./layout";

it("stacks the skip link, header, page and footer in the requested locale", async () => {
  const { container } = render(
    await LegalLayout({
      children: <p data-testid="page">page body</p>,
      params: Promise.resolve({ locale: "ar" }),
    }),
  );
  const shell = container.firstElementChild as HTMLElement;
  expect(shell.className).toContain("min-h-screen");
  expect(screen.getByText("prepkit.shell.skipToContent")).toBeInTheDocument();
  for (const id of ["header", "footer"]) {
    expect(screen.getByTestId(id)).toHaveAttribute("data-locale", "ar");
  }
  const order = Array.from(shell.querySelectorAll("[data-testid]")).map((el) =>
    el.getAttribute("data-testid"),
  );
  expect(order).toEqual(["progress", "header", "page", "footer"]);
});
