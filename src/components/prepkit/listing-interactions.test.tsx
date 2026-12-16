import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CopySourceVersion, ListingSummary } from "./listing-interactions";

describe("listing card interactions", () => {
  it("expands and restores a source summary with accessible disclosure state", () => {
    render(
      <ListingSummary
        text="Full original summary"
        moreLabel="Read more"
        lessLabel="Read less"
        lang="en"
      />,
    );
    const button = screen.getByRole("button", { name: "Read more" });
    const summary = screen.getByText("Full original summary");
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button).toHaveAttribute("aria-controls", summary.id);
    expect(summary).toHaveClass("line-clamp-3");
    fireEvent.click(button);
    expect(screen.getByRole("button", { name: "Read less" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(summary).not.toHaveClass("line-clamp-3");
    fireEvent.click(screen.getByRole("button", { name: "Read less" }));
    expect(summary).toHaveClass("line-clamp-3");
  });
  it("copies the full immutable version and announces completion", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    render(
      <CopySourceVersion
        version={"a".repeat(40)}
        copyLabel="Copy version"
        copiedLabel="Copied"
        failedLabel="Copy failed"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Copy version" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Copied"),
    );
    expect(writeText).toHaveBeenCalledWith("a".repeat(40));
  });
  it("announces unavailable clipboard access without claiming success", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined,
    });
    render(
      <CopySourceVersion
        version="immutable"
        copyLabel="Copy version"
        copiedLabel="Copied"
        failedLabel="Copy failed"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Copy version" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Copy failed"),
    );
  });
});
