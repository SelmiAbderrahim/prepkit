import { render, screen } from "@testing-library/react";
import { createElement } from "react";
import type { ComponentType } from "react";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  dynamicLoader: null as null | (() => Promise<unknown>),
  loading: null as null | ComponentType,
  practice: vi.fn((props: { owner: string }) => <p>{props.owner}</p>),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock("next/dynamic", () => ({
  default: (
    loader: () => Promise<unknown>,
    options: { loading: ComponentType },
  ) => {
    mocks.dynamicLoader = loader;
    mocks.loading = options.loading;
    return mocks.practice;
  },
}));

import { PracticeLoader } from "./loader";

describe("practice client loader", () => {
  it("keeps the practice surface in a no-SSR client boundary", async () => {
    const { container } = render(
      createElement(PracticeLoader, {
        locale: "en",
        owner: "synthetic-owner",
        companies: [],
        company: "",
        role: "",
      }),
    );
    const shell = container.querySelector("[data-practice-shell]");
    expect(shell).toHaveClass("min-w-0");
    // Prompt 61 P2.10: no fixed 90rem reservation (the mobile gap); the
    // skeleton reserves the real layout instead.
    expect(shell?.className).not.toMatch(/min-h-\[/);
    expect(screen.getByText("synthetic-owner")).toBeInTheDocument();
    expect(mocks.practice).toHaveBeenCalledWith(
      expect.objectContaining({ owner: "synthetic-owner" }),
      undefined,
    );
    expect(await mocks.dynamicLoader?.()).toBeTypeOf("function");
  });

  it("announces loading inside a layout-matched skeleton", () => {
    const Loading = mocks.loading as ComponentType;
    const { container } = render(<Loading />);
    expect(screen.getByRole("status")).toHaveTextContent("loading");
    const skeleton = container.querySelector("[data-practice-skeleton]");
    expect(skeleton).not.toBeNull();
    // Four compact markers match the new wizard, without the old quota box.
    expect(
      skeleton?.querySelector("[data-practice-skeleton-quota]"),
    ).toBeNull();
    expect(
      skeleton?.querySelectorAll("[data-practice-skeleton-step]"),
    ).toHaveLength(4);
    expect(
      skeleton?.querySelectorAll("[data-practice-skeleton-field]").length,
    ).toBeGreaterThanOrEqual(2);
    // Static placeholders only: no animation to respect reduced motion.
    expect(skeleton?.innerHTML).not.toMatch(/animate-/);
  });
});
