// Prompt 71 P7.2/P7.4: the lazy host (words, saved progress, picker, a whole
// run) and the small leaves that open it.
import { readFileSync } from "node:fs";

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  provideGuideSearch,
  requestGuide,
  requestGuidePicker,
  resetGuideBridge,
  takeGuideRequest,
} from "@/lib/prepkit/guide/bridge";
import {
  GUIDE_LAUNCHER_EVENT,
  readGuideLauncherShown,
} from "@/lib/prepkit/guide/launcher-storage";
import {
  readGuideStopped,
  writeGuideRun,
  writeGuideStopped,
} from "@/lib/prepkit/guide/storage";

const en = JSON.parse(readFileSync("messages/en.json", "utf8"));
const topics = en.prepkit.guide.topics;

const mocks = vi.hoisted(() => ({
  pathname: "/en/questions/practice/flashcards",
  search: new URLSearchParams(),
  push: vi.fn(),
  preferences: vi.fn(),
  complete: vi.fn(),
  setLauncher: vi.fn(),
  session: { data: null as null | { user: { id: string } } },
}));

const router = vi.hoisted(() => ({
  push: (to: string) => mocks.push(to),
  replace: () => undefined,
  refresh: () => undefined,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => mocks.pathname,
  useSearchParams: () => mocks.search,
}));
vi.mock("@/lib/auth-client", () => ({ useSession: () => mocks.session }));
vi.mock("@/lib/prepkit/member-client", () => ({
  memberApi: () => ({
    guide: {
      preferences: { query: mocks.preferences },
      complete: { mutate: mocks.complete },
      setLauncher: { mutate: mocks.setLauncher },
    },
  }),
}));

import GuideHost, {
  loadGuideSearchRows,
  loadGuideWords,
  warmGuideWords,
} from "./guide-host";
import { GuideLauncher } from "./guide-launcher";
import { GuideLauncherPreference } from "./guide-launcher-preference";
import { GuideOverviewLink } from "./guide-overview-link";
import { GuidePaletteGroup } from "./guide-palette-group";
import { GuideResume } from "./guide-resume";

const USER = "member-1";
const features = { targetedPrep: true };
const fetchWords = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.data = null;
  mocks.preferences.mockResolvedValue({
    guideLauncher: true,
    guidesCompleted: [],
  });
  mocks.complete.mockImplementation(async (id: string) => ({
    guideLauncher: true,
    guidesCompleted: [id],
  }));
  fetchWords.mockImplementation(
    async (url: string) =>
      new Response(
        JSON.stringify({
          prepkit: {
            guide: JSON.parse(
              readFileSync(`messages/${url.split("/").at(-1)}.json`, "utf8"),
            ).prepkit.guide,
          },
        }),
      ),
  );
  vi.stubGlobal("fetch", fetchWords);
});
afterEach(() => {
  resetGuideBridge();
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

describe("guide words loading", () => {
  it("retries after a failure, then keeps one copy per locale without credentials", async () => {
    fetchWords.mockResolvedValueOnce(new Response("no", { status: 500 }));
    await expect(loadGuideWords("fr")).rejects.toThrow("guide words");
    warmGuideWords("fr");
    await loadGuideWords("fr");
    await loadGuideWords("fr");
    expect(fetchWords).toHaveBeenCalledTimes(2);
    expect(fetchWords).toHaveBeenLastCalledWith("/api/prepkit/guide-words/fr", {
      credentials: "omit",
    });
  });

  it("gives the palette rows of the guides that are switched on", async () => {
    const on = await loadGuideSearchRows("en", features);
    expect(on.heading).toBe(en.prepkit.guide.palette.heading);
    expect(on.rows.find((row) => row.id === "add-a-job")?.title).toBe(
      topics["add-a-job"].title,
    );
    const off = await loadGuideSearchRows("en", { targetedPrep: false });
    expect(off.rows.some((row) => row.id === "add-a-job")).toBe(false);
  });
});

describe("GuideHost", () => {
  const host = () =>
    render(<GuideHost userId={USER} locale="en" features={features} />);

  it("opens the picker with the saved progress and the place a guide stopped at", async () => {
    mocks.preferences.mockResolvedValue({
      guideLauncher: true,
      guidesCompleted: ["find-a-resource"],
    });
    writeGuideStopped(USER, "study-with-flashcards", 1);
    // A finished guide keeps no stored place.
    writeGuideStopped(USER, "find-a-resource", 1);
    host();
    act(() => requestGuidePicker());
    const row = (id: string) =>
      document.querySelector(`[data-guide-row="${id}"]`);
    await waitFor(() => expect(row("find-a-resource")).not.toBeNull());
    await waitFor(() =>
      expect(row("find-a-resource")).toHaveAttribute("data-done", "true"),
    );
    expect(row("save-a-resource")).not.toHaveAttribute("data-done");
    expect(row("add-a-job")).toHaveTextContent(topics["add-a-job"].title);
    expect(readGuideStopped(USER)["find-a-resource"]).toBeUndefined();
    expect(readGuideStopped(USER)["study-with-flashcards"]).toBe(1);
  });

  it("still works when the saved preferences cannot be read", async () => {
    mocks.preferences.mockRejectedValue(new Error("offline"));
    host();
    act(() => requestGuidePicker());
    await waitFor(() =>
      expect(document.querySelector("[data-guide-picker]")).not.toBeNull(),
    );
  });

  it("draws nothing while the words cannot be loaded", async () => {
    fetchWords.mockResolvedValue(new Response("no", { status: 503 }));
    const { container } = render(
      <GuideHost userId={USER} locale="de" features={features} />,
    );
    await waitFor(() => expect(fetchWords).toHaveBeenCalled());
    await act(async () => undefined);
    expect(container).toBeEmptyDOMElement();
  });

  it("starts a guide, shows its step, and stops on Escape without completing it", async () => {
    render(
      <>
        <article data-guide="flashcards.card">What is a hash map?</article>
        <button type="button" data-guide="flashcards.flip">
          Show answer
        </button>
        <GuideHost userId={USER} locale="en" features={features} />
      </>,
    );
    act(() => requestGuide("study-with-flashcards", "help"));
    const card = await screen.findByRole("dialog", {
      name: "Read the question",
    });
    expect(card).toBeVisible();
    await act(async () => {
      fireEvent.keyDown(window, { key: "Escape" });
    });
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Read the question" }),
      ).toBeNull(),
    );
    expect(mocks.complete).not.toHaveBeenCalled();
  });

  it("offers to open a step's page instead of moving the member by itself", async () => {
    mocks.pathname = "/en/member";
    render(<GuideHost userId={USER} locale="en" features={features} />);
    act(() => requestGuide("export-or-delete-your-data", "overview"));
    const take = await screen.findByRole("button", { name: "Take me there" });
    expect(mocks.push).not.toHaveBeenCalled();
    fireEvent.click(take);
    expect(mocks.push.mock.calls[0]?.[0]).toMatch(/^\/en\/member\/privacy/);
    mocks.pathname = "/en/questions/practice/flashcards";
  });
});

describe("the ways into the guide", () => {
  it("launcher: opens on press and warms on pointer and focus", () => {
    const onOpen = vi.fn();
    const onWarm = vi.fn();
    render(
      <GuideLauncher
        label="Guide me"
        name="Guide me: pick"
        onOpen={onOpen}
        onWarm={onWarm}
      />,
    );
    const button = screen.getByRole("button", { name: "Guide me: pick" });
    fireEvent.pointerEnter(button);
    fireEvent.focus(button);
    fireEvent.click(button);
    expect(onWarm).toHaveBeenCalledTimes(2);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("overview link: opens the picker, but leaves a modified press to the browser", () => {
    render(<GuideOverviewLink href="/en/help" label="Show me around" />);
    const link = screen.getByRole("link", { name: "Show me around" });
    link.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(link, { ctrlKey: true });
    expect(takeGuideRequest()).toBeNull();
    fireEvent.click(link);
    expect(takeGuideRequest()).toEqual({ type: "pick" });
  });

  it("palette group: filters by the palette's own field and starts the chosen guide", async () => {
    provideGuideSearch(async () => ({
      heading: "Guides",
      rows: [
        { id: "find-a-resource", title: "Find a resource", keywords: [] },
        { id: "submit-a-resource", title: "Submit a link", keywords: [] },
      ],
    }));
    render(
      <div data-pk-palette>
        <input name="q" aria-label="q" defaultValue="" />
        <GuidePaletteGroup />
      </div>,
    );
    await screen.findByRole("heading", { name: "Guides" });
    fireEvent.input(screen.getByLabelText("q"), {
      target: { value: "submit" },
    });
    await waitFor(() =>
      expect(screen.queryByText("Find a resource")).toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Submit a link" }));
    expect(takeGuideRequest()).toMatchObject({
      type: "start",
      guide: "submit-a-resource",
      source: "search",
    });
  });

  it("palette group: lists the guides when the mount provides them after the palette opened", async () => {
    render(<GuidePaletteGroup />);
    act(() =>
      provideGuideSearch(async () => ({
        heading: "Guides",
        rows: [
          { id: "find-a-resource", title: "Find a resource", keywords: [] },
        ],
      })),
    );
    expect(
      await screen.findByRole("button", { name: "Find a resource" }),
    ).toBeVisible();
  });

  it("palette group: stays hidden when the rows cannot be loaded", async () => {
    provideGuideSearch(() => Promise.reject(new Error("offline")));
    const { container } = render(<GuidePaletteGroup />);
    await act(async () => undefined);
    expect(container.querySelector("[data-guide-palette]")).not.toBeVisible();
  });

  it("settings switch: saves on the account, tells the launcher, and goes back on failure", async () => {
    const heard = vi.fn();
    window.addEventListener(GUIDE_LAUNCHER_EVENT, heard);
    mocks.setLauncher.mockResolvedValueOnce({
      guideLauncher: false,
      guidesCompleted: [],
    });
    render(
      <GuideLauncherPreference
        userId={USER}
        initial
        labels={{
          label: "Show the button",
          hint: "hint",
          saving: "Saving",
          failed: "Not saved",
        }}
      />,
    );
    const box = screen.getByRole("checkbox", { name: /Show the button/ });
    fireEvent.click(box);
    expect(screen.getByText("Saving")).toBeVisible();
    await waitFor(() => expect(heard).toHaveBeenCalledTimes(1));
    expect(mocks.setLauncher).toHaveBeenCalledWith({ enabled: false });
    expect(box).not.toBeChecked();
    expect(readGuideLauncherShown(USER)).toBe(false);

    mocks.setLauncher.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(box);
    expect(await screen.findByRole("alert")).toHaveTextContent("Not saved");
    expect(box).not.toBeChecked();
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener(GUIDE_LAUNCHER_EVENT, heard);
  });

  it("public pages: resume only a signed-in member's stored run", async () => {
    const run = {
      guide: "study-with-flashcards",
      step: 0,
    };
    const visitor = render(<GuideResume locale="en" features={features} />);
    expect(visitor.container).toBeEmptyDOMElement();
    visitor.unmount();

    mocks.session.data = { user: { id: USER } };
    const idle = render(<GuideResume locale="en" features={features} />);
    await act(async () => undefined);
    expect(fetchWords).not.toHaveBeenCalled();
    idle.unmount();

    writeGuideRun(USER, run as never);
    render(
      <>
        <article data-guide="flashcards.card">What is a hash map?</article>
        <GuideResume locale="en" features={features} />
      </>,
    );
    expect(
      await screen.findByRole("dialog", { name: "Read the question" }),
    ).toBeVisible();
  });
});
