import { act, render, screen } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CommandPalette, detectShortcutPlatform } from "./command-palette";

const palette = (
  <CommandPalette label="Search" title="Search" searchHref="/ar/search">
    <input name="q" aria-label="Query" />
  </CommandPalette>
);

describe("command palette shortcut hint (prompt 62 P1-27)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("detects Apple platforms from client hints, then platform, then the user agent", () => {
    expect(
      detectShortcutPlatform({
        platform: "Linux x86_64",
        userAgent: "",
        userAgentData: { platform: "macOS" },
      }),
    ).toBe("mac");
    expect(
      detectShortcutPlatform({ platform: "MacIntel", userAgent: "" }),
    ).toBe("mac");
    expect(detectShortcutPlatform({ platform: "iPhone", userAgent: "" })).toBe(
      "mac",
    );
    expect(
      detectShortcutPlatform({
        platform: "",
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      }),
    ).toBe("other");
    expect(
      detectShortcutPlatform({
        platform: "Win32",
        userAgent: "",
        userAgentData: { platform: "Windows" },
      }),
    ).toBe("other");
  });

  it("renders a platform-neutral, fixed-width hint on the server", () => {
    const html = renderToString(palette);
    expect(html).not.toContain("⌘K");
    expect(html).not.toContain("Ctrl K");
    expect(html).toContain('data-pk-shortcut="pending"');
    expect(html).toContain("w-14");
  });

  it.each([
    ["Linux x86_64", "Ctrl K"],
    ["Win32", "Ctrl K"],
    ["MacIntel", "⌘K"],
  ])(
    "shows the %s hint after hydration in the same box (RTL)",
    async (platform, hint) => {
      vi.stubGlobal("navigator", {
        ...navigator,
        platform,
        userAgentData: undefined,
      });
      await act(async () => {
        render(<div dir="rtl">{palette}</div>);
      });
      const kbd = document.querySelector("kbd");
      expect(kbd).toHaveTextContent(hint);
      expect(kbd).toHaveClass("w-14");
      expect(kbd).toHaveAttribute("aria-hidden", "true");
      expect(
        screen.getByRole("button", { name: /Search/ }),
      ).toBeInTheDocument();
    },
  );

  it.each([
    ["MacIntel", "⌘K"],
    ["Win32", "Ctrl K"],
  ])(
    "hydrates the server placeholder on %s without a hydration warning (prompt 70 P3-2)",
    async (platform, hint) => {
      const html = renderToString(palette);
      const container = document.createElement("div");
      container.innerHTML = html;
      document.body.append(container);
      vi.stubGlobal("navigator", {
        ...navigator,
        platform,
        userAgentData: undefined,
      });
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      const recoverable = vi.fn();
      let root: ReturnType<typeof hydrateRoot> | undefined;
      await act(async () => {
        root = hydrateRoot(container, palette, {
          onRecoverableError: recoverable,
        });
      });
      const kbd = container.querySelector("kbd");
      expect(kbd).toHaveTextContent(hint);
      // Prompt 70 P3-1: key names read left to right in Arabic too.
      expect(kbd).toHaveAttribute("dir", "ltr");
      expect(recoverable).not.toHaveBeenCalled();
      expect(errors).not.toHaveBeenCalled();
      await act(async () => root?.unmount());
      container.remove();
      errors.mockRestore();
    },
  );
});
