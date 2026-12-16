import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ mode: "loading" as string }));
vi.mock("./use-member", () => ({ useMemberMode: () => mocks.mode }));

import { GuestOnly } from "./guest-only";

describe("GuestOnly (prompt 62 P1-29)", () => {
  beforeEach(() => {
    mocks.mode = "loading";
  });

  it.each(["loading", "guest"])(
    "keeps the newsletter box while the viewer is %s",
    (mode) => {
      mocks.mode = mode;
      render(
        <GuestOnly>
          <p>newsletter</p>
        </GuestOnly>,
      );
      expect(screen.getByText("newsletter")).toBeVisible();
    },
  );

  it("removes it for a signed-in member", () => {
    mocks.mode = "member";
    const { container } = render(
      <GuestOnly>
        <p>newsletter</p>
      </GuestOnly>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
