import type { InterviewModelOption } from "@/lib/prepkit/interview";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${Object.values(values).join("/")}` : key,
}));

import {
  type ModelCatalogStatus,
  ModelCombobox,
  REMEMBERED_MODEL_STORAGE,
  defaultInterviewModel,
  readRememberedModel,
  rememberModel,
} from "./model-combobox";

function option(
  id: string,
  extra: Partial<InterviewModelOption> = {},
): InterviewModelOption {
  return {
    id,
    label: `Label ${id}`,
    inputPricePer1k: "0.002",
    outputPricePer1k: "0.01",
    contextLength: 8192,
    outputLimit: "max_tokens",
    recommended: false,
    ...extra,
  };
}
const catalog = [
  option("vendor/second-pick", { recommended: true, rank: 2 }),
  option("vendor/top-pick", { recommended: true, rank: 1 }),
  option("alpha/plain"),
  option("beta/unpriced", { inputPricePer1k: null, outputPricePer1k: null }),
];

function Harness({
  initial = "",
  options = catalog as InterviewModelOption[] | null,
  status = "ready" as ModelCatalogStatus,
  stale = false,
  onRequest = vi.fn(),
  onRetry = vi.fn(),
  onValue = vi.fn(),
}) {
  const [value, setValue] = useState(initial);
  return (
    <ModelCombobox
      value={value}
      onChange={(id) => {
        onValue(id);
        setValue(id);
      }}
      options={options ?? undefined}
      status={status}
      stale={stale}
      onRequestOptions={onRequest}
      onRetry={onRetry}
      locale="en"
    />
  );
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("model choice helpers (P2.6)", () => {
  it("defaults to the remembered eligible id, else the top recommendation", () => {
    expect(defaultInterviewModel(catalog, null)).toBe("vendor/top-pick");
    expect(defaultInterviewModel(catalog, "alpha/plain")).toBe("alpha/plain");
    expect(defaultInterviewModel(catalog, "retired/model")).toBe(
      "vendor/top-pick",
    );
    expect(defaultInterviewModel([option("only/one")], null)).toBe("only/one");
    expect(defaultInterviewModel([], null)).toBe("");
  });

  it("remembers model ids only, validated and wrapped in try/catch", () => {
    rememberModel("alpha/plain");
    expect(localStorage.getItem(REMEMBERED_MODEL_STORAGE)).toBe("alpha/plain");
    rememberModel("sk-or-v1-not-a-model");
    expect(localStorage.getItem(REMEMBERED_MODEL_STORAGE)).toBe("alpha/plain");
    localStorage.setItem(REMEMBERED_MODEL_STORAGE, "javascript:alert(1)");
    expect(readRememberedModel()).toBeNull();
    const blocked = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("blocked");
      });
    expect(readRememberedModel()).toBeNull();
    blocked.mockRestore();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => rememberModel("alpha/plain")).not.toThrow();
  });
});

describe("accessible model combobox (P2.6)", () => {
  it("exposes the WAI-ARIA combobox pattern with grouped options and LTR ids", () => {
    render(<Harness />);
    const input = screen.getByRole("combobox", { name: "model" });
    expect(input).toHaveAttribute("aria-autocomplete", "list");
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(input).toHaveAttribute("dir", "ltr");
    // Default selection is the highest-ranked available recommendation.
    expect(input).toHaveValue("Label vendor/top-pick");
    fireEvent.click(input);
    expect(input).toHaveAttribute("aria-expanded", "true");
    const listbox = screen.getByRole("listbox");
    expect(input).toHaveAttribute("aria-controls", listbox.id);
    const groups = within(listbox).getAllByRole("group");
    expect(
      groups.map((group) => group.getAttribute("aria-labelledby")),
    ).toHaveLength(2);
    // P2.6: exactly two groups, Recommended and All models.
    expect(groups[0]).toHaveAccessibleName("recommended");
    expect(groups[1]).toHaveAccessibleName("all");
    const options = screen.getAllByRole("option");
    expect(options.map((item) => item.textContent)).toEqual([
      expect.stringContaining("vendor/top-pick"),
      expect.stringContaining("vendor/second-pick"),
      expect.stringContaining("alpha/plain"),
      expect.stringContaining("beta/unpriced"),
    ]);
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    expect(options[0]?.querySelector("bdi[dir=ltr]")).toHaveTextContent(
      "vendor/top-pick",
    );
    // P1-14: prices per 1M tokens, rounded to cents.
    expect(options[0]).toHaveTextContent("optionPrices:$2.00/$10.00");
    expect(options[3]).toHaveTextContent(
      "optionPrices:priceUnknown/priceUnknown",
    );
  });

  it("keeps the chosen model visible until typing, with a labelled chevron and no repeated line (P1-14)", () => {
    const { container } = render(<Harness />);
    const input = screen.getByRole("combobox", { name: "model" });
    fireEvent.focus(input);
    fireEvent.click(input);
    expect(input).toHaveAttribute("aria-expanded", "true");
    // Opening the list does not blank the field.
    expect(input).toHaveValue("Label vendor/top-pick");
    expect(screen.getAllByRole("option")).toHaveLength(4);
    // The first keystroke (replacing the highlighted name) starts a search.
    fireEvent.change(input, { target: { value: "a" } });
    expect(input).toHaveValue("a");
    fireEvent.change(input, { target: { value: "alpha" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveValue("Label vendor/top-pick");
    const toggle = screen.getByRole("button", { name: "toggle" });
    expect(toggle.textContent).toBe("");
    expect(toggle.querySelector("svg.lucide-chevron-down")).not.toBeNull();
    expect(container.textContent).not.toContain("▾");
    // The old "Selected model: <id>" line is gone; the help text stays.
    expect(
      document.getElementById(input.getAttribute("aria-describedby") ?? ""),
    ).toHaveTextContent(/^help$/);
    fireEvent.click(toggle);
    expect(input).toHaveAttribute("aria-expanded", "true");
    expect(toggle.querySelector("svg")).toHaveClass("rotate-180");
  });

  it("supports Arrow, Home, End, Enter and Escape with focus kept on the input", () => {
    const onValue = vi.fn();
    render(<Harness onValue={onValue} />);
    const input = screen.getByRole("combobox", { name: "model" });
    input.focus();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).toHaveAttribute("aria-expanded", "true");
    const active = () =>
      document.getElementById(
        input.getAttribute("aria-activedescendant") ?? "",
      );
    expect(active()).toHaveTextContent("vendor/top-pick");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(active()).toHaveTextContent("vendor/second-pick");
    fireEvent.keyDown(input, { key: "End" });
    expect(active()).toHaveTextContent("beta/unpriced");
    fireEvent.keyDown(input, { key: "Home" });
    expect(active()).toHaveTextContent("vendor/top-pick");
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(active()).toHaveTextContent("vendor/top-pick");
    fireEvent.keyDown(input, { key: "End" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onValue).toHaveBeenLastCalledWith("beta/unpriced");
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(input).toHaveValue("Label beta/unpriced");
    expect(document.activeElement).toBe(input);
    expect(localStorage.getItem(REMEMBERED_MODEL_STORAGE)).toBe(
      "beta/unpriced",
    );

    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input).toHaveAttribute("aria-expanded", "true");
    fireEvent.change(input, { target: { value: "alpha" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(input).toHaveValue("Label beta/unpriced");
    expect(onValue).toHaveBeenLastCalledWith("beta/unpriced");
    expect(document.activeElement).toBe(input);
  });

  it("filters by label or id, announces the count politely, and shows no results", () => {
    render(<Harness />);
    const input = screen.getByRole("combobox", { name: "model" });
    fireEvent.change(input, { target: { value: "VENDOR pick" } });
    expect(screen.getAllByRole("option")).toHaveLength(2);
    const count = document.querySelector("[data-practice-model-count]");
    expect(count).toHaveAttribute("aria-live", "polite");
    expect(count).toHaveTextContent("count:2");
    fireEvent.change(input, { target: { value: "nothing-matches" } });
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(count).toHaveTextContent("count:0");
    expect(screen.getByText("noResults")).toBeVisible();
    fireEvent.change(input, { target: { value: "alpha/plain" } });
    fireEvent.click(screen.getByRole("option"));
    expect(input).toHaveValue("Label alpha/plain");
  });

  it("searches only what is typed after the selected label", () => {
    render(<Harness />);
    const input = screen.getByRole("combobox", { name: "model" });
    const label = (input as HTMLInputElement).value;
    expect(label).not.toBe("");
    fireEvent.change(input, { target: { value: `${label}alpha/plain` } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
  });

  it("lazy-loads on idle or first use and keeps the selected label while unloaded", () => {
    vi.useFakeTimers();
    const onRequest = vi.fn();
    const view = render(
      <Harness options={null} status="idle" onRequest={onRequest} />,
    );
    expect(onRequest).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(3500));
    expect(onRequest).toHaveBeenCalled();
    onRequest.mockClear();
    const input = screen.getByRole("combobox", { name: "model" });
    fireEvent.focus(input);
    expect(onRequest).toHaveBeenCalled();
    view.rerender(
      <Harness options={null} status="loading" onRequest={onRequest} />,
    );
    fireEvent.click(input);
    expect(screen.getByText("loading")).toBeVisible();

    // Loaded once, then the refetch fails: the label survives.
    view.rerender(<Harness options={catalog} status="ready" />);
    view.rerender(<Harness options={catalog} status="ready" initial="" />);
    const loaded = screen.getByRole("combobox", { name: "model" });
    fireEvent.keyDown(loaded, { key: "Escape" });
    expect(loaded).toHaveValue("Label vendor/top-pick");
    view.rerender(<Harness options={null} status="error" />);
    expect(screen.getByRole("combobox", { name: "model" })).toHaveValue(
      "Label vendor/top-pick",
    );
  });

  it("offers retry on error and marks a stale catalog", () => {
    const onRetry = vi.fn();
    const view = render(
      <Harness options={null} status="error" onRetry={onRetry} />,
    );
    expect(screen.getByText("error")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    view.rerender(<Harness stale />);
    expect(screen.getByText("stale")).toBeVisible();
  });

  it("restores a remembered model only while it is still eligible", () => {
    localStorage.setItem(REMEMBERED_MODEL_STORAGE, "alpha/plain");
    const first = render(<Harness />);
    expect(screen.getByRole("combobox", { name: "model" })).toHaveValue(
      "Label alpha/plain",
    );
    first.unmount();

    localStorage.setItem(REMEMBERED_MODEL_STORAGE, "retired/model");
    const onValue = vi.fn();
    const view = render(
      <Harness options={null} status="idle" onValue={onValue} />,
    );
    // Before the catalog loads the remembered id is shown, unverified.
    expect(onValue).toHaveBeenLastCalledWith("retired/model");
    view.rerender(
      <Harness options={catalog} status="ready" onValue={onValue} />,
    );
    expect(onValue).toHaveBeenLastCalledWith("vendor/top-pick");
    const notice = document.querySelector("[data-practice-model-notice]");
    expect(notice).toHaveTextContent("retired:⁦retired/model⁩/⁦vendor/top-pick⁩");
  });

  it("names a retired remembered model even when the catalog is loaded at mount", () => {
    localStorage.setItem(REMEMBERED_MODEL_STORAGE, "retired/model");
    const onValue = vi.fn();
    render(<Harness options={catalog} status="ready" onValue={onValue} />);
    expect(onValue).toHaveBeenLastCalledWith("vendor/top-pick");
    expect(
      document.querySelector("[data-practice-model-notice]"),
    ).toHaveTextContent("retired:⁦retired/model⁩/⁦vendor/top-pick⁩");
  });

  it("restores an eligible remembered model when the catalog is loaded at mount", () => {
    localStorage.setItem(REMEMBERED_MODEL_STORAGE, "alpha/plain");
    const onValue = vi.fn();
    render(<Harness options={catalog} status="ready" onValue={onValue} />);
    expect(onValue).toHaveBeenLastCalledWith("alpha/plain");
    expect(document.querySelector("[data-practice-model-notice]")).toBeNull();
  });

  it("falls back explicitly when the selected model leaves the catalog", () => {
    const onValue = vi.fn();
    const view = render(<Harness initial="alpha/plain" onValue={onValue} />);
    expect(onValue).not.toHaveBeenCalled();
    view.rerender(
      <Harness
        initial="alpha/plain"
        onValue={onValue}
        options={catalog.filter((item) => item.id !== "alpha/plain")}
      />,
    );
    expect(onValue).toHaveBeenLastCalledWith("vendor/top-pick");
    expect(
      document.querySelector("[data-practice-model-notice]"),
    ).toHaveTextContent("retired:");
  });
});

describe("model catalog clarity", () => {
  it("labels only exact zero prices free and offers no client batch toggle", () => {
    render(
      <Harness
        options={[
          ...catalog,
          option("alpha/free", {
            inputPricePer1k: "0.000",
            outputPricePer1k: "0",
          }),
          option("alpha/unknown:free", {
            inputPricePer1k: null,
            outputPricePer1k: null,
          }),
        ]}
      />,
    );
    const input = screen.getByRole("combobox");
    fireEvent.click(input);
    expect(
      screen.getByRole("option", { name: /alpha\/free/ }),
    ).toHaveTextContent("free");
    expect(screen.getAllByText("free")).toHaveLength(1);
    // The server already drops `:batch` ids; no dead toggle is rendered.
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});
