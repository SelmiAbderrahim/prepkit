import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  emptyPracticeWork,
  practiceError,
  practiceSessionId,
  readPracticeWork,
  savePracticeWork,
  transcriptMarkdown,
} from "./interview-ui";

const owner = "synthetic-member";
const sessionId = "11111111-1111-4111-8111-111111111111";
const requestId = "22222222-2222-4222-8222-222222222222";
const key = `prepkit.practice.${owner}`;

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("practice browser work persistence", () => {
  it.each([
    [sessionId, sessionId],
    [sessionId.toUpperCase(), sessionId.toUpperCase()],
    [null, null],
    [42, null],
    ["not-a-uuid", null],
  ])("normalizes a session identifier", (value, expected) => {
    expect(practiceSessionId(value)).toBe(expected);
  });

  it("round-trips only bounded key-free work in sessionStorage", () => {
    const work = {
      sessionId,
      draft: "A synthetic answer",
      attempt: {
        requestId,
        draft: "A synthetic answer",
        response: "What would you validate next?",
      },
    };
    expect(savePracticeWork(owner, work)).toBe(true);
    expect(readPracticeWork(owner)).toEqual(work);
    expect(localStorage).toHaveLength(0);
    expect(document.cookie).toBe("");
    expect(location.href).not.toContain("synthetic answer");
  });

  it.each([
    ["missing", null],
    ["oversize", "x".repeat(50_001)],
    ["invalid json", "{"],
    ["missing draft", JSON.stringify({ sessionId })],
    ["oversize draft", JSON.stringify({ draft: "x".repeat(12_001) })],
    ["secret-shaped draft", JSON.stringify({ draft: `sk-${"x".repeat(24)}` })],
    [
      "invalid attempt id",
      JSON.stringify({
        draft: "ok",
        attempt: { requestId: "bad", draft: "ok" },
      }),
    ],
    [
      "invalid attempt draft",
      JSON.stringify({
        draft: "ok",
        attempt: { requestId, draft: " " },
      }),
    ],
    [
      "invalid attempt response",
      JSON.stringify({
        draft: "ok",
        attempt: { requestId, draft: "ok", response: " " },
      }),
    ],
  ])("fails closed for %s storage", (_name, raw) => {
    if (raw !== null) sessionStorage.setItem(key, raw);
    expect(readPracticeWork(owner)).toEqual(emptyPracticeWork);
  });

  it("normalizes invalid saved session ids and absent attempts", () => {
    sessionStorage.setItem(
      key,
      JSON.stringify({ sessionId: "bad", draft: "safe", attempt: null }),
    );
    expect(readPracticeWork(owner)).toEqual({
      sessionId: null,
      draft: "safe",
      attempt: null,
    });
  });

  it("fails closed when storage access is refused", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked");
    });
    expect(readPracticeWork(owner)).toEqual(emptyPracticeWork);
    vi.restoreAllMocks();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked");
    });
    expect(
      savePracticeWork(owner, { ...emptyPracticeWork, draft: "safe" }),
    ).toBe(false);
  });

  it.each([
    [{ ...emptyPracticeWork, draft: "x".repeat(50_001) }],
    [{ ...emptyPracticeWork, draft: `Bearer ${"x".repeat(24)}` }],
  ])("refuses unsafe writes", (work) => {
    expect(savePracticeWork(owner, work)).toBe(false);
    expect(sessionStorage).toHaveLength(0);
  });
});

describe("practice UI mappings", () => {
  it.each([
    [{ data: { code: "UNAUTHORIZED" } }, "signIn"],
    [{ data: { code: "TOO_MANY_REQUESTS" } }, "rate"],
    [{ data: { code: "CONFLICT" } }, "conflict"],
    [{ data: { code: "NOT_FOUND" } }, "gone"],
    [{ data: { code: "BAD_REQUEST" } }, "retry"],
    [null, "retry"],
  ])(
    "maps server errors without returning provider details",
    (error, expected) => {
      expect(practiceError(error)).toBe(expected);
    },
  );

  it("exports a stable Markdown transcript", () => {
    const markdown = transcriptMarkdown(
      {
        transcript: [
          { id: "1", role: "user", content: "My answer" },
          { id: "2", role: "assistant", content: "One question?" },
        ],
      } as never,
      { title: "Practice", user: "You", assistant: "Interviewer" },
    );
    expect(markdown).toBe(
      "# Practice\n\n## You\n\nMy answer\n\n## Interviewer\n\nOne question?\n",
    );
  });
});
