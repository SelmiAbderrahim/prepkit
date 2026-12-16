import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  startRound: vi.fn(),
  saveWork: vi.fn(),
  models: vi.fn(),
  assign: vi.fn(),
}));
vi.mock("@/lib/prepkit/member-client", () => ({
  memberApi: () => ({ jobs: { startRound: { mutate: mocks.startRound } } }),
}));
vi.mock("@/lib/prepkit/interview-ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/prepkit/interview-ui")>()),
  savePracticeWork: mocks.saveWork,
}));
vi.mock("@/lib/trpc/client", () => ({
  trpc: { interview: { models: { useQuery: mocks.models } } },
}));
vi.mock("./model-connect", () => ({ ModelConnect: () => null }));
vi.mock("../interview/model-combobox", () => ({
  ModelCombobox: ({
    status,
    onChange,
  }: { status: string; onChange: (id: string) => void }) => (
    <button type="button" onClick={() => onChange("vendor/model-a")}>
      model {status}
    </button>
  ),
}));

import en from "@/../messages/en.json";

import { RoundStarter } from "./job-actions";

const m = en.prepkit.jobs.rounds;
const show = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en as never}>
      <RoundStarter
        locale="en"
        owner="member-1"
        jobId="job-1"
        title="Backend engineer"
        modes={["technical", "behavioral"]}
      />
    </NextIntlClientProvider>,
  );
const start = () =>
  screen.getByRole("button", { name: m.start }) as HTMLButtonElement;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.models.mockReturnValue({ data: { models: [], stale: false } });
  vi.stubGlobal("location", { ...window.location, assign: mocks.assign });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("RoundStarter", () => {
  it("starts a round with the chosen mode, style and model, then opens it", async () => {
    mocks.startRound.mockResolvedValue({ sessionId: "session 1" });
    show();
    expect(start()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "model ready" }));
    fireEvent.change(screen.getByLabelText(m.mode), {
      target: { value: "behavioral" },
    });
    fireEvent.click(start());
    await vi.waitFor(() => expect(mocks.assign).toHaveBeenCalled());
    expect(mocks.startRound).toHaveBeenCalledWith({
      jobId: "job-1",
      mode: "behavioral",
      persona: "neutral",
      model: "vendor/model-a",
      requestId: expect.any(String),
    });
    expect(mocks.saveWork).toHaveBeenCalledWith(
      "member-1",
      expect.objectContaining({
        sessionId: "session 1",
        draft: expect.stringContaining("Backend engineer"),
      }),
    );
    expect(mocks.assign).toHaveBeenCalledWith(
      "/en/member/interviews?session=session%201",
    );
  });

  it("shows the server's message and lets the member try again", async () => {
    mocks.startRound.mockRejectedValue(new Error("Try again in a minute."));
    show();
    fireEvent.click(screen.getByRole("button", { name: "model ready" }));
    fireEvent.click(start());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Try again in a minute.",
    );
    expect(start()).toBeEnabled();
    expect(mocks.saveWork).not.toHaveBeenCalled();
    expect(mocks.assign).not.toHaveBeenCalled();
  });

  it.each([
    [{ isError: true }, "model error"],
    [{}, "model loading"],
  ])("passes the catalog state on: %o", (query, name) => {
    mocks.models.mockReturnValue(query);
    show();
    expect(screen.getByRole("button", { name })).toBeVisible();
  });
});
