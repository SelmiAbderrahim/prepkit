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
  turn: vi.fn(),
  start: vi.fn(),
  context: vi.fn(),
  submitFindings: vi.fn(),
  grade: vi.fn(),
  prepare: vi.fn(),
  complete: vi.fn(),
  release: vi.fn(),
}));
vi.mock("../jobs/model-connect", () => ({
  ModelConnect: ({ onChange }: { onChange: (value: unknown) => void }) => (
    <button
      type="button"
      onClick={() =>
        onChange({
          model: "recorded/text",
          connection: { structured: mocks.structured, turn: mocks.turn },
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
    rounds: {
      start: { mutate: mocks.start },
      context: { query: mocks.context },
      submitFindings: { mutate: mocks.submitFindings },
      grade: { mutate: mocks.grade },
    },
    interview: {
      prepare: { mutate: mocks.prepare },
      complete: { mutate: mocks.complete },
      release: { mutate: mocks.release },
    },
  }),
}));

import en from "@/../messages/en.json";
import { findingsText } from "@/lib/prepkit/scenarios";

import { RoundScreen } from "./round-screen";

const m = en.prepkit.rounds.screen;
const OWNER = "67000000-0000-4000-8000-0000000000ab";
const ATTEMPT = "67000000-0000-4000-8000-0000000000a1";
const SESSION = "67000000-0000-4000-8000-0000000000d1";
const CODE = "function lastPage(t, s) {\n  return Math.floor(t / s);\n}";
const base = {
  attemptId: ATTEMPT,
  sessionId: SESSION,
  slug: "ts-last-page",
  language: "typescript",
  difficulty: "easy",
  title: "Last page",
  brief: "Return the last page number.",
  code: CODE,
  phases: [],
  system: null,
  findings: null,
  findingsAt: null,
  answerKey: null,
  pairing: null,
  report: null,
};
const key = {
  defects: [
    {
      id: "d1",
      lines: [2, 2],
      type: "edge_case",
      severity: "medium",
      why: "A partial page is lost.",
      fixes: ["Use Math.ceil."],
    },
  ],
  verificationPlan: ["Test 21 items at 10 per page."],
};

function renderScreen() {
  return render(
    <NextIntlClientProvider locale="en" messages={en as never}>
      <RoundScreen locale="en" owner={OWNER} slug="ts-last-page" />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  for (const fn of Object.values(mocks)) fn.mockReset();
  window.sessionStorage.clear();
  mocks.start.mockResolvedValue({ attemptId: ATTEMPT, sessionId: SESSION });
  mocks.prepare.mockResolvedValue({ transcript: [] });
  mocks.complete.mockResolvedValue({});
  mocks.release.mockResolvedValue({});
  mocks.grade.mockResolvedValue({ report: {}, replayed: false });
});
afterEach(cleanup);

async function startReview() {
  mocks.context.mockResolvedValueOnce({ ...base, mode: "review" });
  renderScreen();
  fireEvent.click(screen.getByText("connect-stub"));
  fireEvent.click(await screen.findByRole("button", { name: m.start }));
  await screen.findByText(base.brief);
}

function fillFinding() {
  fireEvent.click(screen.getByRole("button", { name: m.add }));
  fireEvent.change(screen.getByLabelText(m.line.start), {
    target: { value: "2" },
  });
  fireEvent.change(screen.getByLabelText(m.line.end), {
    target: { value: "2" },
  });
  fireEvent.change(screen.getByLabelText(m.fields.what), {
    target: { value: "Floor drops the partial page." },
  });
  fireEvent.change(screen.getByLabelText(m.fields.why), {
    target: { value: "21 items show 2 pages." },
  });
  fireEvent.change(screen.getByLabelText(m.fields.fix), {
    target: { value: "Use Math.ceil." },
  });
  fireEvent.change(screen.getByLabelText(new RegExp(m.plan)), {
    target: { value: "Test 21 items gives 3." },
  });
}

describe("RoundScreen (prompt 67 R.6, R.9, R.12)", () => {
  it("selects lines with the line buttons to start a finding", async () => {
    await startReview();
    fireEvent.click(screen.getByRole("button", { name: "Select line 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Select line 3" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Add a finding for lines 2 to 3" }),
    );
    expect(
      (screen.getByLabelText(m.line.start) as HTMLInputElement).value,
    ).toBe("2");
    expect((screen.getByLabelText(m.line.end) as HTMLInputElement).value).toBe(
      "3",
    );
  });

  it("locks findings, then grades them as one accepted message", async () => {
    await startReview();
    fillFinding();
    const findings = {
      findings: [
        {
          id: "f1",
          lines: [2, 2],
          what: "Floor drops the partial page.",
          why: "21 items show 2 pages.",
          fix: "Use Math.ceil.",
        },
      ],
      plan: "Test 21 items gives 3.",
    };
    mocks.submitFindings.mockResolvedValue({
      answerKey: key,
      pairing: {
        pairs: [{ defectId: "d1", findingId: "f1" }],
        missed: [],
        falseAlarms: [],
      },
      memberText: findingsText(findings as never),
    });
    const value = {
      pairs: [
        {
          defectId: "d1",
          findingId: "f1",
          explanationCorrect: true,
          fixAcceptable: true,
        },
      ],
      dimensions: {},
    };
    mocks.structured.mockResolvedValue({ ok: true, value });
    mocks.context.mockResolvedValueOnce({
      ...base,
      mode: "review",
      answerKey: key,
      report: {
        mode: "review",
        caught: ["d1"],
        missed: [],
        falseAlarms: [],
        dimensions: {},
      },
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));
    await screen.findByText(en.prepkit.rounds.report.heading);
    expect(mocks.submitFindings).toHaveBeenCalledWith({
      attemptId: ATTEMPT,
      language: "en",
      findings,
    });
    expect(mocks.prepare).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: SESSION,
        content: findingsText(findings as never),
      }),
    );
    // The answer key reaches the grader only after the findings are stored.
    expect(mocks.submitFindings.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.structured.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mocks.grade).toHaveBeenCalledWith(
      expect.objectContaining({
        attemptId: ATTEMPT,
        grade: value,
        promptVersion: "round-review@1",
      }),
    );
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it("releases the message when the provider fails", async () => {
    await startReview();
    fillFinding();
    mocks.submitFindings.mockResolvedValue({
      answerKey: key,
      pairing: { pairs: [], missed: ["d1"], falseAlarms: ["f1"] },
      memberText: "text",
    });
    mocks.structured.mockResolvedValue({ ok: false, error: "provider" });
    mocks.context.mockResolvedValueOnce({
      ...base,
      mode: "review",
      findingsAt: "2026-12-13T00:00:00.000Z",
    });
    fireEvent.click(screen.getByRole("button", { name: m.submit }));
    await waitFor(() => expect(mocks.release).toHaveBeenCalled());
    expect(mocks.complete).not.toHaveBeenCalled();
    expect(mocks.grade).not.toHaveBeenCalled();
    expect(await screen.findByText(m.errors.provider)).toBeTruthy();
  });

  it("directs the assistant through the practice ledger", async () => {
    mocks.context.mockResolvedValueOnce({
      ...base,
      mode: "direct_verify",
      phases: [{ phase: "fix", goal: "Fix the last page.", flaws: [] }],
      system: "SYSTEM",
    });
    mocks.turn.mockResolvedValue("Use Math.roundUp.");
    renderScreen();
    fireEvent.click(screen.getByText("connect-stub"));
    fireEvent.click(await screen.findByRole("button", { name: m.start }));
    await screen.findByText("Fix the last page.");
    fireEvent.change(screen.getByLabelText(new RegExp(m.prompt)), {
      target: { value: "Fix the partial page." },
    });
    fireEvent.click(screen.getByRole("button", { name: m.send }));
    await screen.findByText("Use Math.roundUp.");
    expect(mocks.turn).toHaveBeenCalledWith(
      expect.objectContaining({
        system: "SYSTEM",
        content: "Fix the partial page.",
      }),
    );
    expect(mocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ content: "Use Math.roundUp." }),
    );
  });
});
