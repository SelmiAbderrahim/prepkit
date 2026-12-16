// @vitest-environment node
// Prompt 71 P7.3: the catalogue's rules (ported from Pulsy). Every topic has a live guide or is listed as written
// only, every live step covers a written step, every guide keeps the step rules (each step has a way forward), every
// target is used by a guide and carried by a component, and every signal a guide waits for is raised by the app.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { LIVE_GUIDES, LIVE_GUIDE_FILES, liveGuidesFor } from "./catalogue";
import { liveGuideOpenersOf } from "./engine";
import { GUIDE_TOPICS_WITHOUT_LIVE_GUIDE, LIVE_GUIDE_IDS } from "./ids";
import {
  liveGuideButtonsGoForward,
  liveGuideIssues,
  liveGuideStepButtons,
  liveGuideTargetNameIssues,
} from "./rules";
import {
  LIVE_GUIDE_SUCCESS_TARGETS,
  LIVE_GUIDE_TARGETS,
  type LiveGuideTarget,
} from "./targets";
import { GUIDE_TOPICS_ALL, guideTopicById } from "./topics";
import type { LiveGuide } from "./types";

const SRC = join(__dirname, "../../..");
const guides = Object.values(LIVE_GUIDES) as LiveGuide[];

function sourceFiles(dir = SRC): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (
        name === "test" ||
        relative(SRC, path) === join("lib", "prepkit", "guide")
      )
        continue;
      out.push(...sourceFiles(path));
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name))
      out.push(path);
  }
  return out;
}
const SOURCE = sourceFiles()
  .map((path) => readFileSync(path, "utf8"))
  .join("\n");
const carried = new Set(
  [...SOURCE.matchAll(/guideTarget\(\s*["']([^"']+)["']/g)].map(
    (match) => match[1] ?? "",
  ),
);
const raised = new Set(
  [...SOURCE.matchAll(/guideDid\(\s*["']([^"']+)["']/g)].map(
    (match) => match[1] ?? "",
  ),
);

function targetsOf(guide: LiveGuide): LiveGuideTarget[] {
  return guide.steps.flatMap((step) =>
    [
      step.target,
      step.opener,
      step.advanceOn.type === "appear" ? step.advanceOn.target : undefined,
      step.doneWhen,
    ].filter((name): name is LiveGuideTarget => Boolean(name)),
  );
}

describe("the catalogue of live guides", () => {
  it("has one file per guide, named by its id", () => {
    for (const [file, guide] of Object.entries(LIVE_GUIDE_FILES))
      expect(guide.id, file).toBe(file);
  });

  it("has a live guide for every topic but the written-only ones", () => {
    expect(Object.keys(LIVE_GUIDES).sort()).toEqual([...LIVE_GUIDE_IDS].sort());
    const written = Object.keys(GUIDE_TOPICS_WITHOUT_LIVE_GUIDE);
    for (const id of written) expect(LIVE_GUIDES).not.toHaveProperty(id);
    expect(GUIDE_TOPICS_ALL.length).toBe(
      LIVE_GUIDE_IDS.length + written.length,
    );
  });

  it("keeps every guide to the step rules", () => {
    for (const guide of guides)
      expect(liveGuideIssues(guide), guide.id).toEqual([]);
    expect(liveGuideTargetNameIssues()).toEqual([]);
  });

  it("gives every step a way forward", () => {
    for (const guide of guides)
      guide.steps.forEach((step, index) => {
        // Every state the page can be in: fresh, came back, already done.
        for (const held of [false, true])
          for (const endTrue of [false, true])
            for (const valueHolds of [false, true])
              for (const nextReady of [false, true]) {
                const buttons = liveGuideStepButtons(step, {
                  first: index === 0,
                  last: index === guide.steps.length - 1,
                  held,
                  endTrue,
                  valueHolds,
                  nextReady,
                });
                expect(
                  liveGuideButtonsGoForward(buttons),
                  `${guide.id}/${step.id}`,
                ).toBe(true);
              }
      });
  });

  it("covers only written steps, and starts where the task begins", () => {
    for (const guide of guides) {
      const topic = guideTopicById(guide.id, { targetedPrep: true });
      expect(topic, guide.id).toBeTruthy();
      for (const step of guide.steps)
        expect(topic?.steps, `${guide.id}/${step.id}`).toContain(
          step.topicStep,
        );
      expect(
        guide.steps[0]?.route,
        `${guide.id}: the first step has a route`,
      ).toBeTruthy();
    }
  });

  it("uses every target, and every target is carried by a component", () => {
    const used = new Set<string>(guides.flatMap(targetsOf));
    for (const guide of guides)
      for (const step of guide.steps)
        for (const opener of liveGuideOpenersOf(step)) used.add(opener);
    const names = Object.keys(LIVE_GUIDE_TARGETS);
    expect(
      names.filter((name) => !used.has(name)),
      "unused targets",
    ).toEqual([]);
    expect(
      names.filter((name) => !carried.has(name)),
      "uncarried targets",
    ).toEqual([]);
    expect(
      [...carried].filter((name) => !(name in LIVE_GUIDE_TARGETS)),
    ).toEqual([]);
    expect(
      LIVE_GUIDE_SUCCESS_TARGETS.filter((name) => !used.has(name)),
    ).toEqual([]);
  });

  it("waits only for signals the app raises", () => {
    for (const guide of guides)
      for (const step of guide.steps)
        if (step.advanceOn.type === "done")
          expect(
            raised.has(step.advanceOn.signal),
            `${guide.id}/${step.id}`,
          ).toBe(true);
  });

  it("offers next guides that exist, and hides the job guide when targeted prep is off", () => {
    for (const guide of guides)
      if (guide.next) expect(LIVE_GUIDES).toHaveProperty(guide.next);
    expect(liveGuidesFor({ targetedPrep: false })).not.toHaveProperty(
      "add-a-job",
    );
    expect(Object.keys(liveGuidesFor({ targetedPrep: true }))).toHaveLength(
      LIVE_GUIDE_IDS.length,
    );
  });

  it("never targets, focuses or waits on the practice key itself", () => {
    const practice = LIVE_GUIDES["start-a-practice-session"];
    const key = practice?.steps.find((step) => step.target === "practice.key");
    expect(key?.advanceOn.type).toBe("appear");
    expect(key?.nextAction).toBeUndefined();
    expect(key?.keyboard).toBeUndefined();
    const last = practice?.steps.at(-1);
    expect(last?.commit).toBe(true);
    expect(last?.advanceOn).toEqual({
      type: "done",
      signal: "practice-started",
    });
  });
});
