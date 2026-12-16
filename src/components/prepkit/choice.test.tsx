import { readFileSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  PkCheckbox,
  PkDisclosure,
  PkRadio,
  PkSelect,
  pkCheckboxClass,
  pkRadioClass,
  pkSelectClass,
} from "./choice";

const physical = /(^|\s)(ml|mr|pl|pr|left|right|text-left|text-right)-/;

const globals = readFileSync("src/styles/globals.css", "utf8");
/** The `@apply` list of a globals.css component class. */
function cssRule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return (
    new RegExp(`${escaped}\\s*\\{\\s*@apply ([^;]+);`).exec(globals)?.[1] ?? ""
  );
}

describe("PkCheckbox and PkRadio (prompt 62 SF.4)", () => {
  it("keeps a native, labelled checkbox painted with tokens", () => {
    render(
      <PkCheckbox
        id="weekly"
        name="weekly"
        label="Weekly digest"
        hint="Mondays"
      />,
    );
    const box = screen.getByRole("checkbox", { name: "Weekly digest" });
    expect(box).toHaveAccessibleDescription("Mondays");
    expect(box).toHaveClass("pk-choice", "pk-checkbox");
    expect(cssRule(".pk-choice")).toContain("appearance-none");
    expect(cssRule(".pk-choice")).toContain("checked:bg-pk-accent");
    expect(cssRule(".pk-choice")).not.toMatch(/#[0-9a-f]{3,6}|rgb\(/i);
    fireEvent.click(screen.getByText("Weekly digest"));
    expect(box).toBeChecked();
  });

  it("groups radios by name with one checked at a time", () => {
    render(
      <fieldset>
        <PkRadio name="level" value="easy" label="Easy" defaultChecked />
        <PkRadio name="level" value="hard" label="Hard" />
      </fieldset>,
    );
    const hard = screen.getByRole("radio", { name: "Hard" });
    fireEvent.click(hard);
    expect(hard).toBeChecked();
    expect(screen.getByRole("radio", { name: "Easy" })).not.toBeChecked();
    expect(hard.className).toBe(pkRadioClass);
    expect(cssRule(".pk-radio")).toContain("rounded-full");
  });

  it("shows a disabled choice with muted tokens", () => {
    render(<PkCheckbox label="Locked" disabled />);
    const box = screen.getByRole("checkbox", { name: "Locked" });
    expect(box).toBeDisabled();
    // Prompt 70 P1-1: the rules live in the `.pk-choice` class.
    expect(pkCheckboxClass.split(" ")).toEqual([
      "peer",
      "pk-choice",
      "pk-checkbox",
    ]);
    expect(cssRule(".pk-choice")).toContain("disabled:bg-pk-sunken");
    expect(cssRule(".pk-choice")).toContain("disabled:cursor-not-allowed");
  });

  it("lays out with logical properties under dir=rtl", () => {
    render(
      <div dir="rtl">
        <PkCheckbox id="ar" label="ملخص أسبوعي" hint="كل اثنين" />
      </div>,
    );
    const label = screen.getByText("ملخص أسبوعي").closest("label");
    expect(label?.className).toContain("pk-choice-row");
    expect(cssRule(".pk-choice-row")).toContain("text-start");
    for (const selector of [".pk-choice-row", ".pk-choice", ".pk-checkbox"])
      expect(cssRule(selector)).not.toMatch(physical);
  });

  it("server-renders without client code", () => {
    expect(renderToString(<PkRadio name="a" label="A" />)).toContain(
      'type="radio"',
    );
  });
});

describe("PkSelect and PkDisclosure (prompt 62 SF.4)", () => {
  it("renders a native select with the shared control look", () => {
    render(
      <PkSelect aria-label="Sort" defaultValue="new">
        <option value="new">Newest</option>
        <option value="old">Oldest</option>
      </PkSelect>,
    );
    const select = screen.getByRole("combobox", { name: "Sort" });
    expect(select.className).toBe(pkSelectClass);
    expect(select.className).toContain("border-pk-line-strong");
    fireEvent.change(select, { target: { value: "old" } });
    expect((select as HTMLSelectElement).value).toBe("old");
  });

  it("uses a native details element whose summary has no own marker", () => {
    const { container } = render(
      <div dir="rtl">
        <PkDisclosure summary="المصدر" defaultOpen>
          تفاصيل
        </PkDisclosure>
      </div>,
    );
    const details = container.querySelector("details");
    const summary = container.querySelector("summary");
    expect(details?.open).toBe(true);
    // No `list-none`: the global token chevron applies to it.
    expect(summary?.className).not.toContain("list-none");
    expect(summary?.className).not.toMatch(physical);
    expect(summary?.textContent).toBe("المصدر");
  });

  it("starts closed by default", () => {
    const { container } = render(
      <PkDisclosure summary="Source">Details</PkDisclosure>,
    );
    expect(container.querySelector("details")?.open).toBe(false);
  });
});
