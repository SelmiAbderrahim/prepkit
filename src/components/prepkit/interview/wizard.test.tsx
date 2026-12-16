import type { PracticeSetupStep } from "@/lib/prepkit/practice-setup";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { PracticeSetup } from "./practice-setup";
import { SetupQuestionStep } from "./setup-question-step";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${Object.values(values).join("/")}` : key,
}));
vi.mock("./setup-question-picker", () => ({
  SetupQuestionPicker: () => <div data-practice-picker-stub />,
}));
beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

it("lets keyboard users choose a mode and style with wrapping arrow navigation", () => {
  function Harness() {
    const [mode, setMode] = useState<
      "technical" | "behavioral" | "system_design" | "genai"
    >("technical");
    const [persona, setPersona] = useState<
      "supportive" | "neutral" | "challenging"
    >("neutral");
    return (
      <SetupQuestionStep
        mode={mode}
        onMode={setMode}
        persona={persona}
        onPersona={setPersona}
        source="interviewer"
        onSource={() => {}}
        question={null}
        onQuestion={() => {}}
        landing={null}
        cleared={null}
      />
    );
  }
  render(<Harness />);
  const group = screen.getByRole("radiogroup", { name: "mode" });
  const radios = within(group).getAllByRole("radio");
  radios[0]?.focus();
  fireEvent.keyDown(radios[0]!, { key: "ArrowRight" });
  expect(radios[1]).toBeChecked();
  expect(radios[1]).toHaveFocus();
  fireEvent.keyDown(radios[1]!, { key: "End" });
  expect(radios[3]).toBeChecked();
  fireEvent.keyDown(radios[3]!, { key: "ArrowRight" });
  expect(radios[0]).toBeChecked();
  const styles = within(
    screen.getByRole("radiogroup", { name: "persona" }),
  ).getAllByRole("radio");
  fireEvent.click(styles[2]!);
  expect(styles[2]).toBeChecked();
});

it("shows a fourth review step, announces changes, and edits a summary line back to its owning step", () => {
  function Harness() {
    const [step, setStep] = useState<PracticeSetupStep>(
      "review" as PracticeSetupStep,
    );
    return (
      <PracticeSetup
        step={step}
        onStep={setStep}
        locale="en"
        values={{
          mode: "system_design",
          persona: "challenging",
          language: "en",
          company: {
            id: "stripe",
            slug: "stripe",
            name: "Stripe",
            allowsAI: "no",
            policyStale: false,
            verificationStatus: "verified",
            policySourceUrl: "https://example.invalid/policy",
            sourcePublishedAt: "2026-04-22T00:00:00.000Z",
          },
          role: "Backend",
          model: "Readable Model",
          source: "interviewer",
          question: null,
          landing: null,
        }}
      >
        <p>Body</p>
      </PracticeSetup>
    );
  }
  render(<Harness />);
  expect(
    within(
      screen.getByRole("list", { name: "setupFlow.stepsLabel" }),
    ).getAllByRole("listitem"),
  ).toHaveLength(4);
  const review = screen.getByRole("region", { name: "setupFlow.summaryTitle" });
  expect(review).toHaveTextContent("Stripe");
  // P1-9: a compact policy summary sits on the company line of Review.
  const policy = review.querySelector('[data-practice-policy="compact"]');
  expect(policy).toHaveTextContent("allowsAI.no");
  expect(policy).toHaveTextContent("aiPolicy.sourceDate:Apr 22, 2026");
  expect(policy).toHaveTextContent("recruiterNotice");
  fireEvent.click(
    within(review).getByRole("button", { name: "wizard.editLine:role" }),
  );
  expect(
    screen.getByRole("heading", { level: 3, name: "setupFlow.steps.settings" }),
  ).toHaveFocus();
  expect(
    document.querySelector("[data-practice-step-announcement]"),
  ).toHaveTextContent("setupFlow.steps.settings");
});

it("selects the existing company name on keyboard focus so a new search replaces it", async () => {
  const { CompanyCombobox } = await import("./company-combobox");
  render(
    <CompanyCombobox
      companies={[
        {
          id: "stripe",
          slug: "stripe",
          name: "Stripe",
          allowsAI: "unknown",
          policyStale: true,
          verificationStatus: "unverified",
          policySourceUrl: "",
          sourcePublishedAt: "",
        },
      ]}
      value="stripe"
      onChange={() => {}}
    />,
  );
  const input = screen.getByRole("combobox", {
    name: "company",
  }) as HTMLInputElement;
  input.setSelectionRange(6, 6);
  fireEvent.focus(input);
  expect(input.selectionStart).toBe(0);
  expect(input.selectionEnd).toBe(6);
});

const values = {
  mode: "technical" as const,
  persona: "neutral" as const,
  language: "en" as const,
  company: null,
  role: "",
  model: "",
  source: "interviewer" as const,
  question: null,
  landing: null,
};

function Wizard({ initial = "question" }: { initial?: PracticeSetupStep }) {
  const [step, setStep] = useState<PracticeSetupStep>(initial);
  return (
    <div data-practice-wizard>
      <PracticeSetup step={step} onStep={setStep} locale="en" values={values}>
        <button type="button" onClick={() => setStep("settings")}>
          next
        </button>
        <button type="button" onClick={() => setStep("question")}>
          back
        </button>
      </PracticeSetup>
    </div>
  );
}

it("bases progress on completed steps: 0% on step 1 (P1-16)", () => {
  const { container, unmount } = render(<Wizard />);
  const bar = container.querySelector<HTMLElement>("[data-practice-progress]");
  expect(bar).toHaveAttribute("data-practice-progress", "0");
  expect(bar?.style.width).toBe("0%");
  fireEvent.click(screen.getByRole("button", { name: "next" }));
  expect(bar).toHaveAttribute("data-practice-progress", "25");
  unmount();
  render(<Wizard initial="review" />);
  expect(document.querySelector("[data-practice-progress]")).toHaveAttribute(
    "data-practice-progress",
    "75",
  );
});

it("scrolls the wizard top into view and focuses the step heading on Next and Back (P1-8)", () => {
  const scroll = vi.fn();
  const original = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = scroll;
  try {
    render(<Wizard />);
    // Not on first render.
    expect(scroll).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "next" }));
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toBe(
      document.querySelector("[data-practice-wizard]"),
    );
    expect(scroll.mock.calls[0]?.[0]).toMatchObject({ block: "start" });
    expect(
      screen.getByRole("heading", {
        level: 3,
        name: "setupFlow.steps.settings",
      }),
    ).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "back" }));
    expect(scroll).toHaveBeenCalledTimes(2);
    expect(
      screen.getByRole("heading", {
        level: 3,
        name: "setupFlow.steps.question",
      }),
    ).toHaveFocus();
  } finally {
    HTMLElement.prototype.scrollIntoView = original;
  }
});

it("shows a compact 'Step 1 of 4' header for phones and keeps the stepper from sm up (P2-15), also in RTL", () => {
  document.documentElement.setAttribute("dir", "rtl");
  try {
    render(<Wizard />);
    const compact = document.querySelector("[data-practice-step-compact]");
    expect(compact).toHaveTextContent(
      "setupFlow.compact:1/4/setupFlow.steps.question",
    );
    expect(compact).toHaveClass("sm:hidden");
    expect(
      screen.getByRole("list", { name: "setupFlow.stepsLabel" }),
    ).toHaveClass("hidden", "sm:grid");
  } finally {
    document.documentElement.removeAttribute("dir");
  }
});

it("uses one selected style with a check for practice mode and interviewer style, and a single source disclosure (P1-16)", () => {
  const { container } = render(
    <SetupQuestionStep
      mode="behavioral"
      onMode={() => {}}
      persona="challenging"
      onPersona={() => {}}
      source="interviewer"
      onSource={() => {}}
      question={null}
      onQuestion={() => {}}
      landing={null}
      cleared={null}
    />,
  );
  for (const [group, value] of [
    ["mode", "modes.behavioral"],
    ["persona", "personas.challenging"],
  ] as const) {
    const radios = within(
      screen.getByRole("radiogroup", { name: group }),
    ).getAllByRole("radio");
    const checked = radios.find((radio) => (radio as HTMLInputElement).checked);
    expect(checked).toHaveAccessibleName(value);
    const card = checked?.closest("label");
    expect(card).toHaveClass("has-[:checked]:bg-pk-accent-soft");
    // The check icon marks the selected card in both groups.
    expect(card?.querySelectorAll("svg.lucide-check")).toHaveLength(1);
    for (const other of radios.filter((radio) => radio !== checked))
      expect(
        other.closest("label")?.querySelector("svg.lucide-check"),
      ).toBeNull();
  }
  // The source question appears once: the disclosure summary; the
  // fieldset legend is for assistive technology only.
  const summary = container.querySelector("summary");
  expect(summary).toHaveTextContent("setupFlow.source.legend");
  expect(summary).not.toHaveClass("list-none");
  expect(
    screen.getByText("setupFlow.source.legend", { selector: "legend" }),
  ).toHaveClass("sr-only");
  // Descriptions live inside each option box, as the radio's description.
  const interviewer = screen.getByRole("radio", {
    name: "setupFlow.source.interviewer",
  });
  expect(interviewer).toHaveAccessibleDescription(
    "setupFlow.source.interviewerHelp",
  );
  expect(interviewer.closest("[data-practice-source]")?.textContent).toContain(
    "setupFlow.source.interviewerHelp",
  );
});

it("keeps the catalog list and Random inside the catalog option box", () => {
  render(
    <SetupQuestionStep
      mode="technical"
      onMode={() => {}}
      source="catalog"
      onSource={() => {}}
      question={null}
      onQuestion={() => {}}
      landing={null}
      cleared={null}
    />,
  );
  const box = document.querySelector('[data-practice-source="catalog"]');
  expect(box?.querySelector("[data-practice-picker-stub]")).not.toBeNull();
  expect(document.querySelector("[data-practice-question]")).toBeNull();
});
