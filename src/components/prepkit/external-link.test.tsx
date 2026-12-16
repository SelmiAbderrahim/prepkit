import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ExternalAnchor, NewTabMark } from "./external-link";

describe("shared external-link treatment (prompt 62 SF.13)", () => {
  it("opens in a new tab without an opener and says so to screen readers", () => {
    render(
      <ExternalAnchor
        href="https://example.invalid/source"
        newTabLabel="(opens in a new tab)"
        className="text-pk-accent"
      >
        Source
      </ExternalAnchor>,
    );
    const link = screen.getByRole("link", {
      name: "Source (opens in a new tab)",
    });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveClass("text-pk-accent");
    expect(link.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("renders the mark alone for buttons", () => {
    render(
      <button type="button">
        Invoices
        <NewTabMark label="(opens in a new tab)" />
      </button>,
    );
    expect(
      screen.getByRole("button", { name: "Invoices (opens in a new tab)" }),
    ).toBeInTheDocument();
  });
});
