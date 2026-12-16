import "server-only";

import { describe, expect, it } from "vitest";

describe("Vitest shared setup", () => {
  it("installs jest-dom matchers while the server-only alias stays inert", () => {
    const element = document.createElement("main");
    element.setAttribute("data-runtime", "jsdom");
    document.body.append(element);

    expect(element).toBeInTheDocument();
    expect(element).toHaveAttribute("data-runtime", "jsdom");
  });
});
