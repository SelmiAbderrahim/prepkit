import { afterEach, describe, expect, it, vi } from "vitest";

import { typedBeforeHydration } from "./typed-before-hydration";

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("text typed before hydration (prompt 58)", () => {
  it("returns what an input or textarea already holds", () => {
    document.body.innerHTML =
      '<input id="email" value="member@example.test"><textarea id="note">kept</textarea>';
    expect(typedBeforeHydration("email")).toBe("member@example.test");
    expect(typedBeforeHydration("note")).toBe("kept");
  });

  it("returns nothing for an empty, missing or non-text element", () => {
    document.body.innerHTML =
      '<input id="empty"><select id="choice"><option value="a">A</option></select>';
    expect(typedBeforeHydration("empty")).toBe("");
    expect(typedBeforeHydration("choice")).toBe("");
    expect(typedBeforeHydration("absent")).toBe("");
  });

  it("returns nothing on the server", () => {
    vi.stubGlobal("document", undefined);
    expect(typedBeforeHydration("email")).toBe("");
  });
});
