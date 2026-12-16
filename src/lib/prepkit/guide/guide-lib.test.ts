// Prompt 71 P7.7: the "Guide me" engine, placement, preconditions, storage, location, search and entry helpers.
import { afterEach, describe, expect, it } from "vitest";

import { LIVE_GUIDES, liveGuidesFor } from "./catalogue";
import {
  LIVE_GUIDE_IDLE,
  type LiveGuideObservation,
  type LiveGuideState,
  liveGuideButtonsOf,
  liveGuideIsRunning,
  liveGuideReduce,
} from "./engine";
import { GUIDE_LINK_PARAM, guideLinkValue, guideTarget } from "./entry";
import type { LiveGuideId } from "./ids";
import { GUIDE_STORAGE_PREFIX, clearGuideStorage } from "./launcher-storage";
import { isGuideLayerEvent, withGuideLayer } from "./layer";
import { guideAddressIsSafe, guideLocationOf, guidePathOf } from "./location";
import { nextGuideAfter } from "./next";
import { placeCard } from "./place";
import { failedPrecondition, suggestGuides } from "./preconditions";
import {
  closestGuides,
  guideSearchFold,
  guideUnsupportedIn,
  searchGuides,
} from "./search";
import {
  readGuidePrefs,
  readGuideRun,
  writeGuidePrefs,
  writeGuideRun,
} from "./storage";
import type { LiveGuideTarget } from "./targets";
import { parseGuideText } from "./text";
import type { LiveGuide } from "./types";

const must = (id: LiveGuideId): LiveGuide => {
  const guide = LIVE_GUIDES[id];
  if (!guide) throw new Error(`missing ${id}`);
  return guide;
};

const at = (
  pathname: string,
  present: LiveGuideTarget[],
): LiveGuideObservation => ({
  location: { pathname, panel: null, tab: null },
  present: new Set(present),
});

function run(
  state: LiveGuideState,
  ...events: Parameters<typeof liveGuideReduce>[1][]
) {
  let current = state;
  const effects: ReturnType<typeof liveGuideReduce>["effects"] = [];
  for (const event of events) {
    const next = liveGuideReduce(current, event);
    current = next.state;
    effects.push(...next.effects);
  }
  return { state: current, effects };
}

describe("guide engine", () => {
  const save = must("save-a-resource");

  it("opens and closes the picker only from rest", () => {
    const open = liveGuideReduce(LIVE_GUIDE_IDLE, { type: "open-picker" });
    expect(open.state).toEqual({ status: "picking" });
    expect(liveGuideReduce(open.state, { type: "close-picker" }).state).toEqual(
      LIVE_GUIDE_IDLE,
    );
  });

  it("walks save-a-resource: route, the save signal, then the Saved page", () => {
    const started = run(LIVE_GUIDE_IDLE, {
      type: "start",
      guide: save,
      source: "picker",
      observation: at("/search", ["search.results"]),
    });
    expect(started.effects[0]).toEqual({
      type: "started",
      guide: "save-a-resource",
      source: "picker",
    });
    expect(liveGuideIsRunning(started.state) && started.state.step).toBe(0);

    const opened = run(started.state, {
      type: "observe",
      guide: save,
      observation: at("/listings/system-design-primer", ["listing.save"]),
    });
    expect(liveGuideIsRunning(opened.state) && opened.state.step).toBe(1);

    // A commit step: "Next" never ends it; only the write's signal does.
    const pressedNext = run(opened.state, { type: "next", guide: save });
    expect(
      liveGuideIsRunning(pressedNext.state) && pressedNext.state.step,
    ).toBe(1);
    const saved = run(opened.state, {
      type: "signal",
      guide: save,
      signal: "favorite-saved",
    });
    expect(liveGuideIsRunning(saved.state) && saved.state.step).toBe(2);
    // Effects count steps from 1.
    expect(saved.effects).toContainEqual({
      type: "step-completed",
      guide: "save-a-resource",
      step: 2,
      by: "action",
    });

    // The page is looked at again after the write (the button now says Saved), then the member opens Saved.
    const arrived = run(
      saved.state,
      {
        type: "observe",
        guide: save,
        observation: at("/listings/system-design-primer", ["listing.saved"]),
      },
      {
        type: "observe",
        guide: save,
        observation: at("/member/saved", ["saved.list"]),
      },
    );
    expect(arrived.state).toMatchObject({ status: "running", step: 3 });
    const there = run(arrived.state, { type: "next", guide: save });
    expect(there.state).toMatchObject({
      status: "done",
      guide: "save-a-resource",
    });
    expect(there.effects).toContainEqual({
      type: "completed",
      guide: "save-a-resource",
    });
  });

  it("ignores a signal raised for another step", () => {
    const started = run(LIVE_GUIDE_IDLE, {
      type: "start",
      guide: save,
      source: "picker",
      observation: at("/search", ["search.results"]),
    });
    const after = run(started.state, {
      type: "signal",
      guide: save,
      signal: "practice-started",
    });
    expect(liveGuideIsRunning(after.state) && after.state.step).toBe(0);
  });

  it("stops with the step it continues from", () => {
    const started = run(LIVE_GUIDE_IDLE, {
      type: "start",
      guide: save,
      source: "deep_link",
      observation: at("/search", ["search.results"]),
    });
    const stopped = run(started.state, { type: "stop" });
    expect(stopped.state).toEqual(LIVE_GUIDE_IDLE);
    expect(stopped.effects).toContainEqual({
      type: "stopped",
      guide: "save-a-resource",
      step: 1,
    });
  });

  it("waits at the practice key step with no Next or Do it for me", () => {
    const practice = must("start-a-practice-session");
    const keyStep = practice.steps.findIndex((step) => step.id === "key");
    const started = run(LIVE_GUIDE_IDLE, {
      type: "start",
      guide: practice,
      source: "picker",
      fromStep: keyStep,
      observation: at("/member/interviews", ["practice.key"]),
    });
    expect(liveGuideIsRunning(started.state) && started.state.step).toBe(
      keyStep,
    );
    if (!liveGuideIsRunning(started.state)) throw new Error("not running");
    const buttons = liveGuideButtonsOf(practice, started.state);
    expect(buttons.forward).not.toBe("do");
    expect(buttons.forward).not.toBe("next");
    // "Next" does nothing there; the review appearing (the member's own key entry) moves on.
    const next = run(started.state, { type: "next", guide: practice });
    expect(liveGuideIsRunning(next.state) && next.state.step).toBe(keyStep);
    const review = run(started.state, {
      type: "observe",
      guide: practice,
      observation: at("/member/interviews", ["practice.review"]),
    });
    expect(liveGuideIsRunning(review.state) && review.state.step).toBe(
      keyStep + 1,
    );
  });
});

describe("guide placement", () => {
  const target = { x: 100, y: 300, width: 200, height: 40 };
  const card = { width: 320, height: 160 };
  const viewport = { width: 1280, height: 800 };

  it("keeps the card inside the viewport and off the target", () => {
    const place = placeCard(target, card, viewport, "ltr");
    expect(place.x).toBeGreaterThanOrEqual(0);
    expect(place.x + card.width).toBeLessThanOrEqual(viewport.width);
    expect(place.y).toBeGreaterThanOrEqual(0);
    expect(place.y + card.height).toBeLessThanOrEqual(viewport.height);
    const overlaps =
      place.x < target.x + target.width &&
      place.x + card.width > target.x &&
      place.y < target.y + target.height &&
      place.y + card.height > target.y;
    expect(overlaps).toBe(false);
  });

  it("puts an inline-side card on the reading side's end in RTL", () => {
    const tall = { x: 560, y: 200, width: 160, height: 400 };
    const ltr = placeCard(tall, card, viewport, "ltr", "end");
    const rtl = placeCard(tall, card, viewport, "rtl", "end");
    expect(ltr.side).toBe("end");
    expect(rtl.side).toBe("end");
    // "end" is the physical right in LTR and the physical left in RTL.
    expect(ltr.x).toBeGreaterThanOrEqual(tall.x + tall.width);
    expect(rtl.x + card.width).toBeLessThanOrEqual(tall.x);
  });
});

describe("guide preconditions and suggestions", () => {
  it("hides the job guide while targeted prep is off", () => {
    const job = must("add-a-job");
    expect(failedPrecondition(job, { features: {} })).toBe("targetedPrep");
    expect(
      failedPrecondition(job, { features: { targetedPrep: true } }),
    ).toBeNull();
    expect(liveGuidesFor({ targetedPrep: false })["add-a-job"]).toBeUndefined();
    expect(liveGuidesFor({ targetedPrep: true })["add-a-job"]).toBeDefined();
  });

  it("suggests by path, skips finished guides and never an unavailable one", () => {
    const available = liveGuidesFor({ targetedPrep: false });
    const onSearch = suggestGuides({ features: {} }, available, [], "/search");
    expect(onSearch[0]).toBe("find-a-resource");
    const done = suggestGuides(
      { features: {} },
      available,
      ["find-a-resource"],
      "/search",
    );
    expect(done).not.toContain("find-a-resource");
    expect(
      suggestGuides({ features: {} }, available, [], "/member/jobs"),
    ).not.toContain("add-a-job");
  });

  it("offers the next open guide, never the finished one", () => {
    const available = liveGuidesFor({ targetedPrep: false });
    const next = nextGuideAfter("save-a-resource", available, []);
    expect(next).toBe("track-a-roadmap-step");
    expect(
      nextGuideAfter("save-a-resource", available, ["track-a-roadmap-step"]),
    ).not.toBe("track-a-roadmap-step");
  });
});

describe("guide storage", () => {
  afterEach(() => window.localStorage.clear());

  it("keeps runs and prefs per member under the guide prefix", () => {
    writeGuideRun("member-a", {
      guide: "save-a-resource",
      step: 2,
      source: "picker",
    });
    expect(readGuideRun("member-a")).toMatchObject({
      guide: "save-a-resource",
      step: 2,
    });
    expect(readGuideRun("member-b")).toBeNull();
    writeGuidePrefs("member-a", {
      launcher: false,
      completed: ["find-a-resource"],
    });
    expect(readGuidePrefs("member-a")).toEqual({
      launcher: false,
      completed: ["find-a-resource"],
    });
    expect(readGuidePrefs("member-b").launcher).toBe(true);
    for (const key of Object.keys(window.localStorage))
      expect(key.startsWith(GUIDE_STORAGE_PREFIX)).toBe(true);
  });

  it("drops tampered records and clears everything on sign-out", () => {
    window.localStorage.setItem(
      `${GUIDE_STORAGE_PREFIX}member-a:run`,
      JSON.stringify({ guide: "not-a-guide", step: 0, source: "picker" }),
    );
    expect(readGuideRun("member-a")).toBeNull();
    window.localStorage.setItem("unrelated", "kept");
    writeGuideRun("member-a", {
      guide: "save-a-resource",
      step: 0,
      source: "picker",
    });
    clearGuideStorage();
    expect(readGuideRun("member-a")).toBeNull();
    expect(window.localStorage.getItem("unrelated")).toBe("kept");
  });
});

describe("guide location and deep links", () => {
  it("strips the locale and reads only panel and tab", () => {
    expect(guidePathOf("/ar/member/saved")).toBe("/member/saved");
    expect(guidePathOf("/en")).toBe("/");
    const location = guideLocationOf(
      "/fr/search",
      new URLSearchParams("q=secret&panel=filters&tab=x%20y"),
    );
    expect(location).toEqual({
      pathname: "/search",
      panel: "filters",
      tab: null,
    });
  });

  it("accepts only an id-shaped deep link value", () => {
    expect(GUIDE_LINK_PARAM).toBe("guide");
    expect(guideLinkValue("save-a-resource")).toBe("save-a-resource");
    expect(guideLinkValue("../admin")).toBeUndefined();
    expect(guideLinkValue("Save")).toBeUndefined();
    expect(guideLinkValue(["save-a-resource"])).toBeUndefined();
    expect(guideAddressIsSafe("/member/saved")).toBe(true);
    expect(guideAddressIsSafe("//evil.example/x")).toBe(false);
    expect(guideAddressIsSafe("https://evil.example/")).toBe(false);
  });

  it("names a target with the data-guide attribute", () => {
    expect(guideTarget("search.results")).toEqual({
      "data-guide": "search.results",
    });
  });
});

describe("guide search", () => {
  const rows = [
    { id: "save-a-resource", title: "Save a resource", keywords: ["bookmark"] },
    { id: "find-a-resource", title: "Find a resource", keywords: ["search"] },
    {
      id: "start-a-practice-session",
      title: "Start a practice session",
      keywords: ["mock interview"],
    },
  ];
  const options = { ignore: ["how", "do", "i", "a"] };

  it("folds accents and Arabic marks", () => {
    expect(guideSearchFold("Évaluer")).toBe("evaluer");
    expect(guideSearchFold("مُراجَعة")).toBe(guideSearchFold("مراجعة"));
  });

  it("finds by title or keyword, ignoring filler words", () => {
    expect(searchGuides(rows, "how do I bookmark", options)[0]?.id).toBe(
      "save-a-resource",
    );
    expect(searchGuides(rows, "mock", options)[0]?.id).toBe(
      "start-a-practice-session",
    );
    expect(searchGuides(rows, "zzzz", options)).toEqual([]);
    expect(closestGuides(rows, "practise", options)[0]?.id).toBe(
      "start-a-practice-session",
    );
  });

  it("names what PrepKit does not do instead of matching a guide", () => {
    const terms = (id: string) =>
      id === "copilot" ? ["copilot", "live interview"] : ["voice"];
    expect(guideUnsupportedIn("a live interview copilot", terms)).toEqual([
      "copilot",
    ]);
    expect(guideUnsupportedIn("save a resource", terms)).toEqual([]);
  });
});

describe("guide text and layer", () => {
  it("splits <ui> marks into control chips", () => {
    expect(parseGuideText("Select <ui>Save</ui> now.")).toEqual([
      { kind: "text", text: "Select " },
      { kind: "ui", text: "Save" },
      { kind: "text", text: " now." },
    ]);
  });

  it("keeps a dialog open for a press on the guide's own layer", () => {
    const layer = document.createElement("div");
    layer.setAttribute("data-guide-layer", "");
    const inner = document.createElement("button");
    layer.append(inner);
    document.body.append(layer);
    let prevented = false;
    const event = {
      target: inner,
      preventDefault: () => {
        prevented = true;
      },
    };
    expect(isGuideLayerEvent(event as never)).toBe(true);
    let own = false;
    withGuideLayer(() => {
      own = true;
    })(event as never);
    expect(prevented).toBe(true);
    expect(own).toBe(false);
    layer.remove();
  });
});
