import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ reportFoot: vi.fn() }));
vi.mock("@/lib/prepkit/member-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/prepkit/member-client")>()),
  memberApi: () => ({ drills: { reportFoot: { query: mocks.reportFoot } } }),
}));

import en from "@/../messages/en.json";

import { ReportFoot, weakestDimension } from "./report-foot";

const m = en.prepkit.reportFoot;
const dims = [
  { name: "Correctness", status: "assessed", score: 3 },
  { name: "Trade-off reasoning", status: "assessed", score: 1 },
  { name: "Communication", status: "assessed", score: 1 },
  { name: "AI fluency", status: "not_assessed", score: null },
];

function show() {
  return render(
    <NextIntlClientProvider locale="en" messages={en as never}>
      <ReportFoot locale="en" dimensions={dims} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => mocks.reportFoot.mockReset());
afterEach(cleanup);

describe("ReportFoot (prompt 67 M.1, moment 3)", () => {
  it("takes the lowest assessed score, first on a tie", () => {
    expect(weakestDimension(dims)).toBe("Trade-off reasoning");
    expect(
      weakestDimension([{ name: "X", status: "not_assessed", score: null }]),
    ).toBeNull();
  });

  it("names the weakest area and the real drill count, then the next drill", async () => {
    mocks.reportFoot.mockResolvedValue({
      ready: 2,
      firstDrillId: "d1",
    });
    show();
    expect(
      await screen.findByText(
        "Your weakest area is Trade-off reasoning. 2 drills are ready.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: m.open }).getAttribute("href"),
    ).toBe("/en/member/drills/d1");
  });
});
