import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  structured: vi.fn(),
  start: vi.fn(),
  prepare: vi.fn(),
  complete: vi.fn(),
  release: vi.fn(),
  submit: vi.fn(),
  read: vi.fn(),
}));
vi.mock("../jobs/model-connect", () => ({
  ModelConnect: ({ onChange }: { onChange: (value: unknown) => void }) => (
    <button
      type="button"
      onClick={() =>
        onChange({
          model: "recorded/text",
          connection: {
            structured: mocks.structured,
            sanitize: (text: string) => text,
          },
        })
      }
    >
      connect-stub
    </button>
  ),
}));
vi.mock("@/lib/prepkit/member-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/prepkit/member-client")>()),
  memberApi: () => ({
    drills: {
      start: { mutate: mocks.start },
      submit: { mutate: mocks.submit },
      read: { query: mocks.read },
    },
    interview: {
      prepare: { mutate: mocks.prepare },
      complete: { mutate: mocks.complete },
      release: { mutate: mocks.release },
    },
  }),
}));

import en from "@/../messages/en.json";
import { DrillScreen } from "./drill-screen";

const m = en.prepkit.drills.screen;
const OWNER = "67000000-0000-4000-8000-0000000000ab";
const SESSION = "67000000-0000-4000-8000-0000000000d1";
const drill = {
  id: "67000000-0000-4000-8000-0000000000e1",
  dimension: "tradeoffs",
  questionText: "How would you cache product pages?",
  tips: ["Name what you give up."],
  language: "en" as const,
  previousScore: 2,
};
const ANSWER =
  "A write-through cache with a short TTL, accepting stale prices.";
const grade = {
  status: "assessed",
  score: 3,
  evidence: ["accepting stale prices"],
  tips: ["Estimate the hit rate."],
  feedback: "You named the trade-off.",
};

function show(props: Partial<Parameters<typeof DrillScreen>[0]> = {}) {
  return render(
    <NextIntlClientProvider locale="en" messages={en as never}>
      <DrillScreen
        locale="en"
        owner={OWNER}
        drill={drill}
        pending={null}
        canStart
        {...props}
      />
    </NextIntlClientProvider>,
  );
}
async function answerAndGrade(text = ANSWER) {
  fireEvent.click(screen.getByRole("button", { name: "connect-stub" }));
  fireEvent.change(screen.getByLabelText(m.answer), {
    target: { value: text },
  });
  fireEvent.click(await screen.findByRole("button", { name: m.grade }));
}

beforeEach(() => {
  for (const fn of Object.values(mocks)) fn.mockReset();
  window.sessionStorage.clear();
  mocks.start.mockResolvedValue({ sessionId: SESSION, attemptId: "a1" });
  mocks.prepare.mockResolvedValue({});
  mocks.complete.mockResolvedValue({ accepted: true });
  mocks.release.mockResolvedValue({ released: true });
  mocks.read.mockResolvedValue({ drill: { dueDay: "2026-12-16" } });
  mocks.submit.mockResolvedValue({
    attempt: {
      status: "assessed",
      score: 3,
      previousScore: 2,
      evidence: ["accepting stale prices"],
      tips: ["Estimate the hit rate."],
      feedback: "You named the trade-off.",
    },
    state: "open",
  });
});
afterEach(cleanup);

describe("drill screen", () => {
  it("reserves, grades in the browser, completes and shows the score beside the last one", async () => {
    mocks.structured.mockResolvedValue({ ok: true, value: grade, attempts: 1 });
    show();
    await answerAndGrade();
    expect(await screen.findByText(m.result)).toBeVisible();
    expect(screen.getByText("3 of 4")).toBeVisible();
    expect(screen.getByText("Before: 2 of 4")).toBeVisible();
    expect(screen.getByText(/comes back on December 16, 2026/)).toBeVisible();
    // Order: start, reserve, grade, complete with the feedback, submit.
    expect(mocks.prepare).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: SESSION, content: ANSWER }),
    );
    const request = mocks.structured.mock.calls[0]![0];
    expect(request.payload).toEqual({
      untrustedQuestion: drill.questionText,
      untrustedAnswer: ANSWER,
      untrustedTips: drill.tips,
    });
    expect(request.check({ ...grade, evidence: ["not in it"] })).toMatch(
      /copied exactly/,
    );
    expect(mocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ content: grade.feedback }),
    );
    expect(mocks.submit).toHaveBeenCalledWith({
      sessionId: SESSION,
      grade,
      promptVersion: "drill-grade@1",
    });
    // The finished drill leaves nothing in this tab.
    expect(window.sessionStorage.length).toBe(0);
  });

  it("gives the reserved message back when the provider fails", async () => {
    mocks.structured.mockResolvedValue({ ok: false, error: "provider" });
    show();
    await answerAndGrade();
    expect(await screen.findByText(m.errors.provider)).toBeVisible();
    expect(mocks.release).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: SESSION }),
    );
    expect(mocks.complete).not.toHaveBeenCalled();
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("says when a twice-invalid grade could not be used", async () => {
    mocks.structured.mockResolvedValue({ ok: false, error: "invalid" });
    show();
    await answerAndGrade();
    expect(await screen.findByText(m.errors.invalid)).toBeVisible();
  });

  it("explains a rate limit without grading", async () => {
    mocks.prepare.mockRejectedValue({ data: { code: "TOO_MANY_REQUESTS" } });
    show();
    await answerAndGrade();
    expect(await screen.findByText(m.errors.rate)).toBeVisible();
    expect(mocks.structured).not.toHaveBeenCalled();
  });

  it("refuses an empty or secret-shaped answer before anything is sent", async () => {
    show();
    await answerAndGrade("sk-or-v1-0123456789abcdef0123456789abcdef");
    expect(await screen.findByText(m.errors.validation)).toBeVisible();
    expect(mocks.start).not.toHaveBeenCalled();
  });

  it("finishes an accepted answer after a refresh without a second message", async () => {
    mocks.structured.mockResolvedValue({ ok: true, value: grade, attempts: 1 });
    show({ pending: { sessionId: SESSION, answer: ANSWER } });
    expect(screen.getByText(m.resume)).toBeVisible();
    expect(screen.getByLabelText(m.answer)).toHaveValue(ANSWER);
    fireEvent.click(screen.getByRole("button", { name: "connect-stub" }));
    fireEvent.click(await screen.findByRole("button", { name: m.grade }));
    await screen.findByText(m.result);
    expect(mocks.start).not.toHaveBeenCalled();
    expect(mocks.prepare).not.toHaveBeenCalled();
    expect(mocks.complete).not.toHaveBeenCalled();
    expect(mocks.submit).toHaveBeenCalled();
  });

  it("retries only the save when the grade is kept in this tab", async () => {
    mocks.structured.mockResolvedValue({ ok: true, value: grade, attempts: 1 });
    mocks.submit.mockRejectedValueOnce(new Error("network"));
    show();
    await answerAndGrade();
    expect(await screen.findByText(m.errors.save)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: m.grade }));
    await screen.findByText(m.result);
    expect(mocks.structured).toHaveBeenCalledTimes(1);
    expect(mocks.prepare).toHaveBeenCalledTimes(1);
    expect(mocks.complete).toHaveBeenCalledTimes(1);
    expect(mocks.submit).toHaveBeenCalledTimes(2);
  });

  it("keeps an unsent answer in this tab", async () => {
    const first = show();
    fireEvent.change(screen.getByLabelText(m.answer), {
      target: { value: "half an answer" },
    });
    first.unmount();
    show();
    await waitFor(() =>
      expect(screen.getByLabelText(m.answer)).toHaveValue("half an answer"),
    );
  });
});
