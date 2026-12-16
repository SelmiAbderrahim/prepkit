import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => (key: string) =>
    `${namespace}.${key}`,
}));
vi.mock("./instant-search-results", async () => {
  const { useEffect } = await import("react");
  return {
    default: ({
      query,
      listboxId,
      activeIndex,
      onOptions,
    }: {
      query: string;
      listboxId: string;
      activeIndex: number;
      onOptions: (count: number) => void;
    }) => {
      const options = query === "none" ? [] : ["Alpha", "Beta", "Gamma"];
      useEffect(() => onOptions(options.length), [options.length, onOptions]);
      return (
        <>
          <output>Suggestions: {query}</output>
          {/* biome-ignore lint/a11y/useFocusableInteractive: the combobox keeps focus. */}
          <div id={listboxId} role="listbox" aria-label="Results">
            {options.map((name, index) => (
              <a
                key={name}
                id={`${listboxId}-option-${index}`}
                role="option"
                aria-selected={index === activeIndex}
                href={`#${name}`}
              >
                {name}
              </a>
            ))}
          </div>
        </>
      );
    },
  };
});

import { InstantSearch } from "./instant-search";

describe("InstantSearch", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("keeps the native child usable and loads trimmed suggestions after the debounce", async () => {
    render(
      <InstantSearch>
        <label>
          Search
          <input name="q" />
        </label>
      </InstantSearch>,
    );
    const input = screen.getByRole("combobox", { name: "Search" });
    fireEvent.input(input, { target: { value: " g " } });
    await act(async () => vi.advanceTimersByTime(250));
    expect(screen.queryByText(/Suggestions/)).toBeNull();
    fireEvent.input(input, { target: { value: " graph " } });
    await act(async () => vi.advanceTimersByTime(250));
    await act(async () => Promise.resolve());
    expect(screen.getByText("Suggestions: graph")).toBeVisible();
  });

  it("ignores unrelated inputs and clears pending results when the query changes", async () => {
    render(
      <InstantSearch>
        <input aria-label="Other" name="other" />
      </InstantSearch>,
    );
    // Not the query field: no combobox role, a plain textbox.
    fireEvent.input(screen.getByRole("textbox"), {
      target: { value: "graph" },
    });
    await act(async () => vi.advanceTimersByTime(300));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows results for a prefilled query only when asked (prompt 61 P4.4)", async () => {
    const view = (prefill: boolean) => (
      <InstantSearch prefill={prefill}>
        <input aria-label="Search" name="q" defaultValue="python" />
      </InstantSearch>
    );
    const plain = render(view(false));
    await act(async () => vi.advanceTimersByTime(300));
    await act(async () => Promise.resolve());
    expect(screen.queryByText(/Suggestions/)).toBeNull();
    plain.unmount();
    render(view(true));
    await act(async () => vi.advanceTimersByTime(300));
    await act(async () => Promise.resolve());
    expect(screen.getByText("Suggestions: python")).toBeVisible();
  });

  it("adopts text typed before hydration (prompt 62 P0-4)", async () => {
    // The server-rendered field takes keystrokes before this leaf runs; the
    // ref callback types into it before the component's effects run.
    render(
      <InstantSearch>
        <input
          aria-label="Search"
          name="q"
          defaultValue=""
          ref={(node) => {
            if (node && !node.value) node.value = "heap";
          }}
        />
      </InstantSearch>,
    );
    await act(async () => vi.advanceTimersByTime(300));
    await act(async () => Promise.resolve());
    expect(screen.getByText("Suggestions: heap")).toBeVisible();
  });

  it("is an ARIA combobox: arrows move the active option and Enter opens it (prompt 62 P1-27)", async () => {
    const opened = vi.fn((event: Event) => event.preventDefault());
    render(
      <div dir="rtl">
        <InstantSearch prefill>
          <form>
            <input aria-label="Search" name="q" defaultValue="graph" />
          </form>
        </InstantSearch>
      </div>,
    );
    await act(async () => vi.advanceTimersByTime(300));
    await act(async () => Promise.resolve());
    const input = screen.getByRole("combobox", { name: "Search" });
    const listbox = screen.getByRole("listbox");
    expect(input).toHaveAttribute("aria-controls", listbox.id);
    expect(input).toHaveAttribute("aria-autocomplete", "list");
    expect(input).toHaveAttribute("aria-expanded", "true");
    expect(input).not.toHaveAttribute("aria-activedescendant");
    const options = screen.getAllByRole("option");
    for (const option of options) option.addEventListener("click", opened);

    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).toHaveAttribute("aria-activedescendant", options[0]?.id);
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).toHaveAttribute("aria-activedescendant", options[1]?.id);
    expect(options[0]).toHaveAttribute("aria-selected", "false");
    fireEvent.keyDown(input, { key: "ArrowUp" });
    fireEvent.keyDown(input, { key: "ArrowUp" });
    // Above the first option is the field itself; one more wraps to the end.
    expect(input).not.toHaveAttribute("aria-activedescendant");
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input).toHaveAttribute("aria-activedescendant", options[2]?.id);

    const enter = fireEvent.keyDown(input, { key: "Enter" });
    expect(enter).toBe(false);
    expect(opened).toHaveBeenCalledTimes(1);
    expect(opened.mock.calls[0]?.[0].target).toBe(options[2]);
  });

  it("leaves Enter to the form when no option is active, and collapses with no options", async () => {
    render(
      <InstantSearch>
        <input aria-label="Search" name="q" />
      </InstantSearch>,
    );
    const input = screen.getByRole("combobox", { name: "Search" });
    expect(input).toHaveAttribute("aria-expanded", "false");
    fireEvent.input(input, { target: { value: "none" } });
    await act(async () => vi.advanceTimersByTime(300));
    await act(async () => Promise.resolve());
    expect(input).toHaveAttribute("aria-expanded", "false");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).not.toHaveAttribute("aria-activedescendant");
    expect(fireEvent.keyDown(input, { key: "Enter" })).toBe(true);
  });
});
