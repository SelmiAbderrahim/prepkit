import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  OPEN_PRACTICE_ORIGIN,
  type PracticeSetup,
  defaultPracticeSetup,
  finishBlock,
  practiceSetupKey,
  practiceSetupOrigin,
  questionBlock,
  questionStepComplete,
  reachablePracticeStep,
  readPracticeSetup,
  savePracticeSetup,
  sendBlock,
  settingsBlock,
  startBlock,
} from "./practice-setup";

const owner = "synthetic-member";
const origin = '["question-id",null,"",""]';
const question = {
  id: "61000000-0000-4000-8000-000000000061",
  slug: "two-sum",
  title: "Synthetic two sum",
  mode: "technical" as const,
};
const setup: PracticeSetup = {
  ...defaultPracticeSetup("en"),
  step: "connect",
  mode: "technical",
  source: "catalog",
  question,
  persona: "challenging",
  language: "ar",
  companyId: "company-id",
  role: "Backend engineer",
  model: "recorded/text",
};

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

describe("practice setup persistence (prompt 61 P2.2)", () => {
  it("round-trips key-free setup in this tab's sessionStorage only", () => {
    expect(savePracticeSetup(owner, origin, setup)).toBe(true);
    expect(sessionStorage.getItem(practiceSetupKey(owner))).toContain(
      "recorded/text",
    );
    expect(localStorage.length).toBe(0);
    expect(readPracticeSetup(owner, origin)).toEqual(setup);
  });

  it("ignores setup saved for a different practice intent", () => {
    savePracticeSetup(owner, origin, setup);
    expect(readPracticeSetup(owner, '["other",null,"",""]')).toBeNull();
    expect(readPracticeSetup("someone-else", origin)).toBeNull();
  });

  it("resumes the last setup of this tab when Practice opens without an intent (prompt 62 P1-7)", () => {
    expect(origin).toBe(
      practiceSetupOrigin({
        questionId: "question-id",
        mode: null,
        company: "",
        role: "",
      }),
    );
    expect(OPEN_PRACTICE_ORIGIN).toBe('[null,null,"",""]');
    savePracticeSetup(owner, origin, setup);
    // The plain page (nav, a return visit) restores it ...
    expect(readPracticeSetup(owner, OPEN_PRACTICE_ORIGIN)).toEqual(setup);
    // ... a different intent still starts fresh, and so does another owner.
    expect(
      readPracticeSetup(
        owner,
        practiceSetupOrigin({
          questionId: null,
          mode: "genai",
          company: "",
          role: "",
        }),
      ),
    ).toBeNull();
    expect(readPracticeSetup("someone-else", OPEN_PRACTICE_ORIGIN)).toBeNull();
  });

  it("refuses secret-shaped values on write and read", () => {
    const secret = `sk-or-v1-${"a".repeat(40)}`;
    expect(savePracticeSetup(owner, origin, { ...setup, role: secret })).toBe(
      false,
    );
    expect(sessionStorage.getItem(practiceSetupKey(owner))).toBeNull();
    sessionStorage.setItem(
      practiceSetupKey(owner),
      JSON.stringify({ v: 1, origin, setup: { ...setup, role: secret } }),
    );
    expect(readPracticeSetup(owner, origin)).toBeNull();
  });

  it.each([
    ["not json", "{"],
    ["wrong version", JSON.stringify({ v: 2, origin, setup })],
    [
      "unknown step",
      JSON.stringify({ v: 1, origin, setup: { ...setup, step: "pay" } }),
    ],
    [
      "unknown mode",
      JSON.stringify({ v: 1, origin, setup: { ...setup, mode: "voice" } }),
    ],
    [
      "bad question id",
      JSON.stringify({
        v: 1,
        origin,
        setup: { ...setup, question: { ...question, id: "x" } },
      }),
    ],
    [
      "bad model",
      JSON.stringify({ v: 1, origin, setup: { ...setup, model: "a b" } }),
    ],
    ["oversized", JSON.stringify({ v: 1, origin, pad: "x".repeat(20000) })],
  ])("discards a corrupted record (%s)", (_label, raw) => {
    sessionStorage.setItem(practiceSetupKey(owner), raw);
    expect(readPracticeSetup(owner, origin)).toBeNull();
  });

  it("fails closed when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked");
    });
    expect(savePracticeSetup(owner, origin, setup)).toBe(false);
    expect(readPracticeSetup(owner, origin)).toBeNull();
  });
});

describe("practice setup steps", () => {
  it("treats the interviewer, a matching catalog question and a matching landing question as chosen", () => {
    const base = defaultPracticeSetup("en");
    expect(questionStepComplete(base)).toBe(true);
    expect(
      questionStepComplete({ ...base, source: "catalog", question: null }),
    ).toBe(false);
    expect(questionStepComplete({ ...base, source: "catalog", question })).toBe(
      true,
    );
    expect(
      questionStepComplete({
        ...base,
        mode: "behavioral",
        source: "catalog",
        question,
      }),
    ).toBe(false);
    const landing = { mode: "behavioral" as const, question: "Disagreement?" };
    expect(
      questionStepComplete({
        ...base,
        mode: "behavioral",
        source: "landing",
        landing,
      }),
    ).toBe(true);
    expect(
      questionStepComplete({ ...base, source: "landing", landing: null }),
    ).toBe(false);
  });

  it("never restores a step whose earlier choices are incomplete", () => {
    expect(reachablePracticeStep(setup)).toBe("connect");
    expect(
      reachablePracticeStep({ ...setup, source: "catalog", question: null }),
    ).toBe("question");
    expect(reachablePracticeStep({ ...setup, step: "settings" })).toBe(
      "settings",
    );
  });
});

describe("disabled primary action reasons (prompt 61 P2.10)", () => {
  it("explains the question step", () => {
    expect(questionBlock({ busy: false, complete: true })).toBeNull();
    expect(questionBlock({ busy: false, complete: false })).toBe("question");
    expect(questionBlock({ busy: true, complete: false })).toBe("busy");
  });

  it("explains the settings step", () => {
    const ready = { busy: false, catalog: "ready" as const, model: true };
    expect(settingsBlock(ready)).toBeNull();
    expect(settingsBlock({ ...ready, catalog: "idle", model: false })).toBe(
      "catalogLoading",
    );
    expect(settingsBlock({ ...ready, catalog: "loading", model: false })).toBe(
      "catalogLoading",
    );
    expect(settingsBlock({ ...ready, catalog: "error", model: false })).toBe(
      "catalogError",
    );
    expect(settingsBlock({ ...ready, model: false })).toBe("model");
    expect(settingsBlock({ ...ready, busy: true })).toBe("busy");
  });

  it("explains Start in priority order", () => {
    const ready = {
      busy: false,
      online: true,
      question: true,
      catalog: "ready" as const,
      model: true,
      connected: true,
      keyFailed: false,
    };
    expect(startBlock(ready)).toBeNull();
    expect(startBlock({ ...ready, busy: true, online: false })).toBe("busy");
    expect(startBlock({ ...ready, online: false, connected: false })).toBe(
      "offline",
    );
    expect(startBlock({ ...ready, question: false })).toBe("question");
    expect(startBlock({ ...ready, model: false, catalog: "loading" })).toBe(
      "catalogLoading",
    );
    expect(startBlock({ ...ready, model: false, catalog: "error" })).toBe(
      "catalogError",
    );
    expect(startBlock({ ...ready, model: false })).toBe("model");
    expect(startBlock({ ...ready, connected: false })).toBe("key");
    expect(startBlock({ ...ready, keyFailed: true })).toBe("keyFailed");
  });

  it("explains Send and Finish", () => {
    const send = { busy: false, online: true, connected: true, answer: true };
    expect(sendBlock(send)).toBeNull();
    expect(sendBlock({ ...send, busy: true })).toBe("busy");
    expect(sendBlock({ ...send, online: false })).toBe("offline");
    expect(sendBlock({ ...send, connected: false })).toBe("key");
    expect(sendBlock({ ...send, answer: false })).toBe("answer");
    const finish = {
      busy: false,
      online: true,
      connected: true,
      turns: 1,
      unsaved: false,
    };
    expect(finishBlock(finish)).toBeNull();
    expect(finishBlock({ ...finish, busy: true })).toBe("busy");
    expect(finishBlock({ ...finish, online: false })).toBe("offline");
    expect(finishBlock({ ...finish, connected: false })).toBe("key");
    expect(finishBlock({ ...finish, turns: 0 })).toBe("noTurns");
    expect(finishBlock({ ...finish, unsaved: true })).toBe("unsaved");
  });
});
