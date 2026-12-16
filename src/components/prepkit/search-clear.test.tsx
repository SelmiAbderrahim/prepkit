import { fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string) =>
      `${namespace}.${key}`,
}));

import { SearchBar } from "./search-bar";
import { SearchClear } from "./search-clear";

describe("search field clear button (prompt 62 P1-27)", () => {
  it("is a no-JS link to the same search without the query before hydration", async () => {
    const html = renderToStaticMarkup(
      await SearchBar({
        locale: "ar",
        id: "pk-search-page",
        defaultValue: "graphs",
        keep: { type: ["book", "tool"], sort: "newest" },
      }),
    );
    document.body.innerHTML = html;
    const link = screen.getByRole("link", {
      name: "prepkit.ui.search.clear",
    });
    expect(link).toHaveAttribute(
      "href",
      "/ar/search?type=book&type=tool&sort=newest",
    );
    expect(link).toHaveAttribute("rel", "nofollow");
    // The native cancel mark is hidden and room is kept at the inline end.
    expect(screen.getByRole("searchbox")).toHaveClass("pe-11");
    document.body.innerHTML = "";
  });

  it("renders no clear control for an empty field before hydration", () => {
    const html = renderToStaticMarkup(
      <SearchClear
        inputId="q"
        href="/en/search"
        label="Clear search"
        initiallyVisible={false}
      />,
    );
    expect(html).toBe("");
  });

  it("empties the field, notifies listeners and returns focus once hydrated (RTL)", () => {
    const onInput = vi.fn();
    render(
      <div dir="rtl">
        <input
          id="pk-q"
          aria-label="Search"
          type="search"
          defaultValue="graphs"
          onInput={(event) => onInput(event.currentTarget.value)}
        />
        <SearchClear
          inputId="pk-q"
          href="/ar/search"
          label="Clear search"
          initiallyVisible
        />
      </div>,
    );
    const input = screen.getByRole("searchbox", { name: "Search" });
    const clear = screen.getByRole("button", { name: "Clear search" });
    expect(clear).toHaveAttribute("aria-controls", "pk-q");
    // Logical placement: the inline end, mirrored in Arabic.
    expect(clear.className).toContain("end-0.5");
    fireEvent.click(clear);
    expect(input).toHaveValue("");
    expect(onInput).toHaveBeenCalledWith("");
    expect(input).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
    // Typing again brings it back.
    fireEvent.input(input, { target: { value: "trees" } });
    expect(
      screen.getByRole("button", { name: "Clear search" }),
    ).toBeInTheDocument();
  });
});
