import { act, fireEvent, render, screen } from "@testing-library/react";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const theme = vi.hoisted(() => ({
  current: "system" as string | undefined,
  set: vi.fn(),
  providerProps: null as null | Record<string, unknown>,
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: theme.current, setTheme: theme.set }),
  ThemeProvider: ({
    children,
    ...props
  }: React.PropsWithChildren<Record<string, unknown>>) => {
    theme.providerProps = props;
    return <>{children}</>;
  },
}));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => `theme.${key}`,
  NextIntlClientProvider: ({ children }: React.PropsWithChildren) => (
    <>{children}</>
  ),
}));

import { Providers } from "@/components/providers";

import {
  PkThemeRadios,
  PublicThemeToggle,
  THEME_CHOICES,
} from "./theme-toggle";

beforeEach(() => {
  theme.current = "system";
  theme.set.mockReset();
});

describe("theme choice (P1-2)", () => {
  it("offers Light, Dark and System and stores the pick", () => {
    expect(THEME_CHOICES).toEqual(["light", "dark", "system"]);
    render(<PkThemeRadios legend="Appearance" />);
    const group = screen.getByRole("group", { name: "Appearance" });
    expect(group).toBeInTheDocument();
    const radios = screen.getAllByRole("radio");
    expect(radios.map((radio) => radio.getAttribute("value"))).toEqual([
      "light",
      "dark",
      "system",
    ]);
    expect(screen.getByRole("radio", { name: "theme.system" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "theme.dark" }));
    expect(theme.set).toHaveBeenCalledWith("dark");
  });

  it("treats an unknown stored value as System", () => {
    theme.current = undefined;
    render(<PkThemeRadios legend="Appearance" />);
    expect(screen.getByRole("radio", { name: "theme.system" })).toBeChecked();
  });

  it("renders the header control as a labelled menu trigger", async () => {
    render(<PublicThemeToggle />);
    const trigger = screen.getByRole("button", { name: "theme.toggle" });
    expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    await act(async () => {
      fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
      fireEvent.keyDown(trigger, { key: "Enter" });
    });
    const items = await screen.findAllByRole("menuitemradio");
    expect(items.map((item) => item.textContent)).toEqual([
      "theme.light",
      "theme.dark",
      "theme.system",
    ]);
    expect(
      screen.getByRole("menuitemradio", { name: "theme.system" }),
    ).toHaveAttribute("aria-checked", "true");
  });

  it("follows prefers-color-scheme without a flash: system default and a nonce'd pre-paint script", () => {
    render(
      <Providers nonce="nonce-62">
        <p>child</p>
      </Providers>,
    );
    expect(theme.providerProps).toMatchObject({
      attribute: "class",
      defaultTheme: "system",
      enableSystem: true,
      nonce: "nonce-62",
    });
  });

  it("works in RTL documents", () => {
    document.documentElement.dir = "rtl";
    try {
      render(<PkThemeRadios legend="المظهر" />);
      expect(screen.getByRole("group", { name: "المظهر" })).toBeInTheDocument();
      expect(screen.getAllByRole("radio")).toHaveLength(3);
    } finally {
      document.documentElement.dir = "";
    }
  });
});
