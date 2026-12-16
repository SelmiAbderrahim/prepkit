import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Prompt 68: the "Starter path / Full path" toggle inside the real progress
 * provider. Session, guest storage and tRPC are stubbed; everything else
 * (visibility, chips, step list, announcement) is the shipped code.
 */
const mocks = vi.hoisted(() => ({
  guest: {
    kind: "ready",
    state: { version: 1, favorites: [], progress: [] },
  } as {
    kind: "ready";
    state: {
      version: 1;
      favorites: never[];
      progress: { roadmapId: string; completedNodeIds: string[] }[];
    };
  },
}));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: (namespace: string) =>
    Object.assign(
      (key: string, values?: Record<string, unknown>) =>
        `${namespace}.${key}${values ? ` ${Object.values(values).join(" ")}` : ""}`,
      {
        rich: (key: string, values: Record<string, () => ReactNode>) => (
          <>
            {`${namespace}.${key} `}
            {Object.values(values).map((render) => render())}
          </>
        ),
      },
    ),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/en/roadmaps/x" }));
vi.mock("./use-member", () => ({
  useMemberMode: () => "guest",
  useGuestState: () => [mocks.guest, vi.fn(() => true)],
  useSignInHref: () => "/en/sign-in",
}));
vi.mock("@/lib/trpc/client", () => ({
  trpc: {
    useUtils: () => ({}),
    roadmaps: {
      progress: { useQuery: () => ({ data: undefined, isPending: false }) },
      trackingUsage: { useQuery: () => ({ data: undefined }) },
      setNodeComplete: { useMutation: () => ({ isPending: false }) },
      mergeGuestState: { useMutation: () => ({ isPending: false }) },
    },
  },
}));

import {
  ContinueButton,
  PathChips,
  ProgressSummary,
  RoadmapProgressProvider,
  StarterPathToggle,
  StepNav,
  TimelineGroupItem,
  TimelineStep,
} from "./roadmap-progress";

const ROADMAP = "68200000-0000-4000-8000-000000000001";
const ids = [1, 2, 3, 4].map(
  (n) => `68200000-0000-4000-8000-00000000001${n}`,
) as [string, string, string, string];
const steps = ids.map((id, index) => ({
  id,
  title: `Step ${index + 1}`,
  number: index + 1,
  anchor: `step-${index + 1}`,
  sectionId: null,
}));
const starterIds = [ids[0], ids[2]];

function page(options: { starter?: string[] } = {}) {
  return (
    <RoadmapProgressProvider
      roadmapId={ROADMAP}
      nodeIds={ids}
      steps={steps}
      starterIds={options.starter ?? starterIds}
    >
      <ul>
        <PathChips
          className="chip"
          full={{ steps: "4 steps", hours: "About 10 hours" }}
          starter={{ steps: "2 steps", hours: "About 4 hours" }}
        />
      </ul>
      <ContinueButton />
      <StarterPathToggle hint="Begin with 2 foundational steps." />
      <ProgressSummary locale="en" total={ids.length} />
      <nav aria-label="steps">
        <StepNav />
      </nav>
      <ol>
        <TimelineStep nodeId={ids[0]} level={3} />
        <TimelineStep nodeId={ids[2]} level={3} />
        <TimelineGroupItem nodeId="group" stepIds={[ids[1], ids[3]]} count={2}>
          <ol>
            <TimelineStep nodeId={ids[1]} level={4} />
            <TimelineStep nodeId={ids[3]} level={4} />
          </ol>
        </TimelineGroupItem>
      </ol>
    </RoadmapProgressProvider>
  );
}

const stepRow = (id: string) =>
  document.querySelector(`[data-timeline-step="${id}"]`) as HTMLElement;
const announcer = () =>
  document.querySelector("[data-progress-announcer]")?.textContent;
const radio = (value: "starter" | "full") =>
  document.querySelector(`[data-path-option="${value}"]`) as HTMLInputElement;

beforeEach(() => {
  mocks.guest = {
    kind: "ready",
    state: { version: 1, favorites: [], progress: [] },
  };
});

describe("prompt 68 starter path toggle", () => {
  it("defaults to the full path in the server render and after hydration", () => {
    const markup = renderToString(page());
    expect(markup).toContain('data-path-option="full"');
    expect(markup).not.toMatch(/data-timeline-step="[^"]+"[^>]*hidden/);
    render(page());
    expect(radio("full").checked).toBe(true);
    expect(radio("starter").checked).toBe(false);
    for (const id of ids) expect(stepRow(id).hidden).toBe(false);
    expect(document.querySelector('[data-chip="steps"]')?.textContent).toBe(
      "4 steps",
    );
    expect(document.querySelector("[data-starter-hint]")).toBeNull();
  });

  it("switches to the starter path and back, recomputing every view", () => {
    render(page());
    const starter = radio("starter");
    starter.focus();
    act(() => {
      fireEvent.click(starter);
    });
    expect(radio("starter").checked).toBe(true);
    expect(document.activeElement).toBe(starter);
    expect(stepRow(ids[0]).hidden).toBe(false);
    expect(stepRow(ids[1]).hidden).toBe(true);
    expect(stepRow(ids[2]).hidden).toBe(false);
    expect(stepRow(ids[3]).hidden).toBe(true);
    // The group with no starter step hides; its steps stay in the DOM.
    expect(
      (document.querySelector('[data-roadmap-group="group"]') as HTMLElement)
        .hidden,
    ).toBe(true);
    const links = [
      ...document.querySelectorAll<HTMLElement>("[data-step-link]"),
    ].map((link) => link.dataset.stepLink);
    expect(links).toEqual(starterIds);
    expect(document.querySelector('[data-chip="steps"]')?.textContent).toBe(
      "2 steps",
    );
    expect(document.querySelector('[data-chip="hours"]')?.textContent).toBe(
      "About 4 hours",
    );
    expect(document.querySelector("[data-starter-hint]")?.textContent).toBe(
      "Begin with 2 foundational steps.",
    );
    expect(document.querySelector("[data-starter-progress]")?.textContent).toBe(
      "prepkit.detail.timeline.starterProgress 0 2",
    );
    expect(announcer()).toBe("prepkit.detail.timeline.starterAnnounce 2");

    act(() => {
      fireEvent.click(radio("full"));
    });
    expect(radio("full").checked).toBe(true);
    for (const id of ids) expect(stepRow(id).hidden).toBe(false);
    expect(document.querySelector('[data-chip="steps"]')?.textContent).toBe(
      "4 steps",
    );
    expect(announcer()).toBe("prepkit.detail.timeline.fullAnnounce 4");
  });

  it("uses native radios in a labelled fieldset, so the keyboard works", () => {
    render(page());
    const group = screen.getByRole("group", {
      name: "prepkit.detail.timeline.pathLegend",
    });
    const options = [
      ...group.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
    ];
    expect(options.map((option) => option.name)).toEqual([
      "roadmap-path",
      "roadmap-path",
    ]);
    expect(
      screen.getByRole("radio", {
        name: "prepkit.detail.timeline.starterPath",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("radio", { name: "prepkit.detail.timeline.fullPath" }),
    ).toBeTruthy();
    // A keyboard selection fires the same change as a click.
    act(() => {
      fireEvent.click(
        screen.getByRole("radio", {
          name: "prepkit.detail.timeline.starterPath",
        }),
      );
    });
    expect(stepRow(ids[1]).hidden).toBe(true);
  });

  it("keeps completed steps visible and done on the starter path", () => {
    mocks.guest = {
      kind: "ready",
      state: {
        version: 1,
        favorites: [],
        progress: [{ roadmapId: ROADMAP, completedNodeIds: [ids[1]] }],
      },
    };
    render(page());
    act(() => {
      fireEvent.click(radio("starter"));
    });
    expect(stepRow(ids[1]).hidden).toBe(false);
    expect(stepRow(ids[1]).dataset.status).toBe("done");
    expect(
      (document.querySelector('[data-roadmap-group="group"]') as HTMLElement)
        .hidden,
    ).toBe(false);
    expect(stepRow(ids[3]).hidden).toBe(true);
    // The full-path count is unchanged by the view.
    expect(document.querySelector("[data-progress-count]")?.textContent).toBe(
      "prepkit.detail.timeline.stepsDone 1 4",
    );
    // The hero action starts at the first unfinished step of the view.
    expect(
      document
        .querySelector("[data-hero-action]")
        ?.getAttribute("data-hero-action"),
    ).toBe("continue");
  });

  it("renders no toggle without starter data", () => {
    render(page({ starter: [] }));
    expect(document.querySelector("[data-starter-toggle]")).toBeNull();
    for (const id of ids) expect(stepRow(id).hidden).toBe(false);
  });

  it("renders in Arabic RTL chrome with logical spacing only", () => {
    const { container } = render(
      <div dir="rtl" lang="ar">
        {page()}
      </div>,
    );
    const toggle = container.querySelector(
      "[data-starter-toggle]",
    ) as HTMLElement;
    expect(toggle.closest("[dir]")?.getAttribute("dir")).toBe("rtl");
    expect(toggle.outerHTML).not.toMatch(
      /\b(?:ml|mr|pl|pr|left|right)-|text-(?:left|right)\b/,
    );
    act(() => {
      fireEvent.click(radio("starter"));
    });
    expect(stepRow(ids[1]).hidden).toBe(true);
  });
});
