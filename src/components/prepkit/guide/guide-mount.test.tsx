// Prompt 71 P7.4: the `?guide=<id>` deep link. The parameter leaves the
// address through the history API (no server round trip that could hold the
// start), and the guide is requested at once.
import { render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { takeGuideRequest } from "@/lib/prepkit/guide/bridge";
import type { GuideFeatures } from "@/lib/prepkit/guide/topics";

const nav = vi.hoisted(() => ({
  replace: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
  search: "",
  pathname: "/en/member/privacy",
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: nav.replace,
    push: nav.push,
    refresh: nav.refresh,
  }),
  usePathname: () => nav.pathname,
  // Stable between renders, as Next's is until the address changes.
  useSearchParams: () => {
    if (params.source !== nav.search)
      Object.assign(params, {
        source: nav.search,
        value: new URLSearchParams(nav.search),
      });
    return params.value;
  },
}));
const params: { source: string | null; value: URLSearchParams } = {
  source: null,
  value: new URLSearchParams(),
};

// The lazy runtime is not under test here.
vi.mock("./guide-host", () => ({
  default: () => null,
  warmGuideWords: () => undefined,
  loadGuideSearchRows: async () => [],
}));

import { GuideMount } from "./guide-mount";

const features = {} as GuideFeatures;

function mount(deepLinks = true) {
  return render(
    <GuideMount
      userId="member-1"
      locale="en"
      features={features}
      label="Guide me"
      name="Guide me: show a task step by step"
      launcher={false}
      deepLinks={deepLinks}
    />,
  );
}

describe("GuideMount deep link", () => {
  let replaceState: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    window.history.replaceState(null, "", "/en/member/privacy");
    replaceState = vi.spyOn(window.history, "replaceState");
  });
  afterEach(() => {
    replaceState.mockRestore();
    takeGuideRequest();
    nav.replace.mockReset();
    window.localStorage.clear();
  });

  it("starts the guide and drops only the guide parameter, without a router navigation", async () => {
    nav.search = "guide=export-or-delete-your-data&tab=data";
    mount();
    await waitFor(() => expect(replaceState).toHaveBeenCalled());
    expect(replaceState.mock.calls.at(-1)?.[2]).toBe(
      "/en/member/privacy?tab=data",
    );
    expect(nav.replace).not.toHaveBeenCalled();
    expect(takeGuideRequest()).toMatchObject({
      type: "start",
      guide: "export-or-delete-your-data",
      source: "deep_link",
    });
  });

  it("cleans the address of an unknown guide without starting anything", async () => {
    nav.search = "guide=no-such-guide";
    mount();
    await waitFor(() => expect(replaceState).toHaveBeenCalled());
    expect(replaceState.mock.calls.at(-1)?.[2]).toBe("/en/member/privacy");
    expect(nav.replace).not.toHaveBeenCalled();
    expect(takeGuideRequest()).toBeNull();
  });

  it("ignores the parameter where deep links are off (public pages)", () => {
    nav.search = "guide=find-a-resource";
    mount(false);
    expect(replaceState).not.toHaveBeenCalled();
    expect(takeGuideRequest()).toBeNull();
  });
});
