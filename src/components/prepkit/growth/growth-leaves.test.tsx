import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useFragmentToken } from "./use-fragment-token";

describe("small growth leaves", () => {
  it("reads only a bounded fragment token and updates on hash changes", async () => {
    function Probe() {
      const token = useFragmentToken();
      return (
        <output>
          {token === undefined ? "waiting" : (token ?? "missing")}
        </output>
      );
    }
    history.replaceState({}, "", "#token=synthetic-fragment-token");
    render(<Probe />);
    expect(
      await screen.findByText("synthetic-fragment-token"),
    ).toBeInTheDocument();
    act(() => {
      history.replaceState({}, "", "#token=short");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(await screen.findByText("missing")).toBeInTheDocument();
    act(() => {
      history.replaceState({}, "", `#token=${"x".repeat(513)}`);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(screen.getByText("missing")).toBeInTheDocument();
  });
});
