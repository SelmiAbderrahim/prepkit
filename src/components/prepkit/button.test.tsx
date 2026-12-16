import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PkButton, pkDisabledClass } from "./button";
import { ClientButton } from "./hydration";

describe("PkButton disabled state (prompt 62 SF.2)", () => {
  it("shares one AA disabled style with ClientButton", () => {
    render(
      <>
        <PkButton disabled>Save</PkButton>
        <ClientButton disabled>Toggle</ClientButton>
      </>,
    );
    for (const name of ["Save", "Toggle"]) {
      const button = screen.getByRole("button", { name });
      expect(button).toBeDisabled();
      for (const token of pkDisabledClass.split(" "))
        expect(button.className).toContain(token);
    }
  });

  it("keeps the same button node, and focus, when it becomes enabled or disabled", () => {
    for (const Button of [PkButton, ClientButton]) {
      const { rerender, unmount } = render(
        <Button disabled disabledReason="Nothing to clear">
          Clear
        </Button>,
      );
      const before = screen.getByRole("button", { name: "Clear" });
      rerender(<Button disabledReason={null}>Clear</Button>);
      const enabled = screen.getByRole("button", { name: "Clear" });
      expect(enabled).toBe(before);
      expect(enabled).toBeEnabled();
      expect(enabled).not.toHaveAttribute("aria-describedby");
      enabled.focus();
      rerender(
        <Button disabled disabledReason="Nothing to clear">
          Clear
        </Button>,
      );
      expect(screen.getByRole("button", { name: "Clear" })).toBe(before);
      expect(before).toHaveAccessibleDescription("Nothing to clear");
      unmount();
    }
  });

  it("shows a visible reason linked through aria-describedby", () => {
    render(
      <PkButton
        disabled
        aria-describedby="other"
        disabledReason="Add a title first"
      >
        Publish
      </PkButton>,
    );
    const button = screen.getByRole("button", { name: "Publish" });
    const reason = screen.getByText("Add a title first");
    expect(reason).toBeVisible();
    expect(button.getAttribute("aria-describedby")?.split(" ")).toEqual([
      "other",
      reason.id,
    ]);
    expect(button).toHaveAccessibleDescription("Add a title first");
  });

  it("hides the reason while the button is enabled or loading", () => {
    const { rerender } = render(
      <PkButton disabledReason="Add a title first">Publish</PkButton>,
    );
    expect(screen.queryByText("Add a title first")).toBeNull();
    expect(screen.getByRole("button")).not.toHaveAttribute("aria-describedby");
    rerender(
      <PkButton loading disabledReason="Add a title first">
        Publish
      </PkButton>,
    );
    expect(screen.queryByText("Add a title first")).toBeNull();
    expect(screen.getByRole("button")).toHaveAttribute("aria-busy", "true");
  });

  it("server-renders the reason so it never appears late", () => {
    const html = renderToString(
      <PkButton disabled width="full" disabledReason="Sign in to save">
        Save
      </PkButton>,
    );
    expect(html).toContain("Sign in to save");
    expect(html).toMatch(/aria-describedby="[^"]+"/);
  });

  it("keeps the reason in reading order under dir=rtl", () => {
    render(
      <div dir="rtl" lang="ar">
        <ClientButton disabled disabledReason="أضف عنوانا أولا">
          نشر
        </ClientButton>
      </div>,
    );
    const button = screen.getByRole("button", { name: "نشر" });
    expect(button).toHaveAccessibleDescription("أضف عنوانا أولا");
    const frame = button.parentElement;
    expect(frame?.hasAttribute("data-pk-disabled-reason")).toBe(true);
    expect(frame?.lastElementChild?.textContent).toBe("أضف عنوانا أولا");
    // Logical layout only: no physical left/right utilities.
    expect(frame?.className).not.toMatch(/\b(ml|mr|pl|pr|left|right)-/);
  });
});

describe("Focus ring adoption (prompt 62 SF.1)", () => {
  it("leaves the global token ring on PrepKit buttons", () => {
    render(<PkButton>Go</PkButton>);
    expect(screen.getByRole("button").className).not.toMatch(
      /outline-none|focus-visible:ring/,
    );
  });

  it("has no PrepKit component that swaps the ring for outline-none", () => {
    const root = path.resolve(__dirname);
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const file = path.join(dir, name);
        if (statSync(file).isDirectory()) walk(file);
        else if (/\.tsx$/.test(name) && !/\.test\.tsx$/.test(name)) {
          const text = readFileSync(file, "utf8");
          if (/focus-visible:outline-none[^"]*focus-visible:ring-/.test(text))
            offenders.push(path.relative(root, file));
        }
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});
