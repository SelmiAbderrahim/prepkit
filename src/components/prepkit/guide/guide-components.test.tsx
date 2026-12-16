// Prompt 71 P7.7: the guide picker's row states and the live card's focus and Escape.
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import en from "@/../messages/en.json";
import { LIVE_GUIDES } from "@/lib/prepkit/guide/catalogue";
import type { LiveGuideEffect } from "@/lib/prepkit/guide/engine";
import type { LiveGuideId } from "@/lib/prepkit/guide/ids";
import { readGuideRun } from "@/lib/prepkit/guide/storage";
import { GuidePicker, type GuidePickerRow } from "./guide-picker";
import { GuideRuntime, type GuideText, useGuideApi } from "./guide-runtime";

const wrap = (ui: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={en as never} timeZone="UTC">
      {ui}
    </NextIntlClientProvider>,
  );

const row = (
  id: LiveGuideId,
  extra: Partial<GuidePickerRow> = {},
): GuidePickerRow => ({
  id,
  title: en.prepkit.guide.topics[id].title,
  keywords: [],
  group: "directory",
  groupName: "Find and save resources",
  steps: LIVE_GUIDES[id]?.steps.length ?? 0,
  ...extra,
});

afterEach(() => window.localStorage.clear());

describe("GuidePicker", () => {
  const rows = [
    row("find-a-resource", { done: true }),
    row("save-a-resource", { resumeAt: 1, resumable: true }),
    row("study-with-flashcards", { resumeAt: 2, resumable: false }),
    row("submit-a-resource"),
  ];

  it("shows done, in-progress and stopped rows and starts from the right step", () => {
    const onStart = vi.fn();
    wrap(
      <GuidePicker
        rows={rows}
        suggested={["submit-a-resource"]}
        onStart={onStart}
        onClose={vi.fn()}
        readAllHref="/en/help"
      />,
    );
    const dialog = screen.getByRole("dialog", {
      name: "What do you want to do?",
    });
    const done = dialog.querySelector('[data-guide-row="find-a-resource"]');
    expect(done).toHaveAttribute("data-done", "true");
    expect(done).toHaveTextContent("3 steps · Done");

    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "In progress · Continue from step 2",
      }),
    );
    expect(onStart).toHaveBeenLastCalledWith("save-a-resource", {
      source: "resume",
      fromStep: 1,
    });

    // A stopped step that cannot be opened on its own offers "Start again".
    const stopped = dialog.querySelector(
      '[data-guide-row="study-with-flashcards"]',
    );
    expect(stopped).toHaveTextContent("Stopped at step 3");
    expect(
      within(stopped as HTMLElement).getByRole("button", {
        name: "Start again",
      }),
    ).toBeVisible();

    const suggested = dialog.querySelector(
      '[data-guide-row="submit-a-resource"][data-source="suggestion"]',
    );
    expect(suggested).not.toBeNull();
  });

  it("filters by search, says when nothing matches and names what PrepKit does not do", () => {
    wrap(
      <GuidePicker
        rows={rows}
        suggested={[]}
        onStart={vi.fn()}
        onClose={vi.fn()}
        readAllHref="/en/help"
        search={{
          ignore: ["how", "do", "i", "a"],
          unsupportedTerms: (id) =>
            id === "copilot" ? ["copilot", "live interview"] : ["voice"],
        }}
      />,
    );
    const input = screen.getByRole("searchbox", { name: "Search guides" });
    fireEvent.change(input, { target: { value: "submit" } });
    expect(
      document.querySelectorAll("[data-guide-row]").length,
    ).toBeGreaterThan(0);
    expect(
      document.querySelector('[data-guide-row="submit-a-resource"]'),
    ).not.toBeNull();
    expect(
      document.querySelector('[data-guide-row="find-a-resource"]'),
    ).toBeNull();

    fireEvent.change(input, { target: { value: "qqqqqq" } });
    expect(screen.getByText("No guide matches “qqqqqq”.")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Read the written help instead" }),
    ).toHaveAttribute("href", "/en/help");

    fireEvent.change(input, { target: { value: "voice" } });
    expect(
      document.querySelector('[data-guide-unsupported="voice"]'),
    ).toHaveTextContent("Practice sessions are text only.");
  });
});

describe("GuideRuntime card", () => {
  const text: GuideText = {
    title: (id) => en.prepkit.guide.topics[id].title,
    result: () => null,
    step: (id, step) => {
      const topic = en.prepkit.guide.topics[id] as {
        steps: Record<string, { title: string; text: string }>;
      };
      const words = topic.steps[step.topicStep ?? step.id];
      return { title: words?.title ?? "", text: words?.text ?? "" };
    },
  };

  function Starter() {
    const api = useGuideApi();
    return (
      <button
        type="button"
        onClick={() =>
          api?.startGuide("study-with-flashcards", { source: "picker" })
        }
      >
        start
      </button>
    );
  }

  it("takes the focus on a reading step, and Escape stops the guide and gives it back", async () => {
    const effects: LiveGuideEffect[] = [];
    wrap(
      <>
        <article data-guide="flashcards.card">What is a hash map?</article>
        <button type="button" data-guide="flashcards.flip">
          Show answer
        </button>
        <GuideRuntime
          guides={{
            "study-with-flashcards": LIVE_GUIDES["study-with-flashcards"],
          }}
          text={text}
          userId="member-1"
          location={{
            pathname: "/questions/practice/flashcards",
            panel: null,
            tab: null,
          }}
          navigate={vi.fn()}
          fullGuideHref={(id) => `/en/help/${id}`}
          onEffect={(effect) => effects.push(effect)}
          settleAfterMs={0}
        >
          <Starter />
        </GuideRuntime>
      </>,
    );
    const starter = screen.getByRole("button", { name: "start" });
    starter.focus();
    fireEvent.click(starter);

    const card = await screen.findByRole("dialog", {
      name: "Read the question",
    });
    expect(card).toHaveTextContent("Step 1 of 3");
    await waitFor(() =>
      expect(card.contains(document.activeElement)).toBe(true),
    );
    expect(readGuideRun("member-1")).toMatchObject({
      guide: "study-with-flashcards",
      step: 0,
    });

    await act(async () => {
      fireEvent.keyDown(window, { key: "Escape" });
    });
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Read the question" }),
      ).toBeNull(),
    );
    expect(effects).toContainEqual(
      expect.objectContaining({
        type: "stopped",
        guide: "study-with-flashcards",
        step: 1,
      }),
    );
    // The focus goes back where it was (the step's target, else the button that started it).
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
  });
});
