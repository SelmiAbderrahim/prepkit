import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { Fragment, StrictMode, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  online: true,
  searchSession: null as string | null,
  models: ["recorded/text"] as string[] | undefined,
  modelsError: false,
  connectionEnabled: true,
  session: null as Record<string, any> | null,
  create: vi.fn(),
  read: vi.fn(),
  prepare: vi.fn(),
  complete: vi.fn(),
  release: vi.fn(),
  finish: vi.fn(),
  modelsRefetch: vi.fn(),
  turn: vi.fn(),
  report: vi.fn(),
  stop: vi.fn(),
  setMessages: vi.fn(),
  clearError: vi.fn(),
  sanitize: vi.fn((text: string) =>
    text.replace(/sk-[A-Za-z0-9_-]{20,}/g, "[REDACTED]"),
  ),
  transport: null as null | {
    reconnectToStream: () => Promise<unknown>;
    sendMessages: (input: { abortSignal?: AbortSignal }) => Promise<
      ReadableStream<any>
    >;
  },
  useAbortSignal: false,
  addNonTextPart: false,
  honorButtonDisabled: true,
  keyOnConnection: null as null | ((value: unknown) => void),
  keyOnOutcome: null as null | ((value: string | null) => void),
  realKeyEntry: false,
  catalog: [] as Array<Record<string, unknown>>,
  catalogError: false,
  randomQuestion: vi.fn(),
  exportHandler: null as null | (() => void),
  sendHandler: null as null | (() => void),
  startHandler: null as null | (() => void),
  /**
   * Prompt 70 P0-3: when set, `useTranslations` resolves against this exact
   * client catalog, like the page's provider does, and records every
   * namespace or key it cannot resolve instead of inventing a string.
   */
  subset: null as null | Record<string, unknown>,
  misses: [] as string[],
}));

vi.mock("next-intl", () => {
  const resolve = (root: unknown, path: string) =>
    path
      .split(".")
      .reduce<unknown>(
        (node, part) =>
          node && typeof node === "object"
            ? (node as Record<string, unknown>)[part]
            : undefined,
        root,
      );
  return {
    useTranslations: (namespace?: string) => {
      const subset = mocks.subset;
      if (subset && namespace) {
        const scope = resolve(subset, namespace);
        if (!scope || typeof scope !== "object")
          mocks.misses.push(`namespace ${namespace}`);
        return (key: string) => {
          if (typeof resolve(scope, key) !== "string")
            mocks.misses.push(`${namespace}.${key}`);
          return key;
        };
      }
      return (key: string, values?: Record<string, unknown>) =>
        values ? `${key}:${Object.values(values).join("/")}` : key;
    },
  };
});
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: React.ComponentProps<"a">) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => ({ get: () => mocks.searchSession }),
}));
vi.mock("@/components/prepkit/detail/use-member", () => ({
  useOnline: () => mocks.online,
}));
vi.mock("@/components/prepkit/button", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/prepkit/button")>()),
  PkButton: ({
    children,
    disabled,
    variant: _variant,
    size: _size,
    width: _width,
    loading,
    disabledReason,
    onClick,
    ...props
  }: React.ComponentProps<"button"> & {
    variant?: string;
    size?: string;
    width?: string;
    loading?: boolean;
    disabledReason?: React.ReactNode;
  }) => {
    const invoke = () => onClick?.({} as React.MouseEvent<HTMLButtonElement>);
    if (children === "export") mocks.exportHandler = invoke;
    if (children === "send" || children === "retrySave")
      mocks.sendHandler = invoke;
    if (children === "start") mocks.startHandler = invoke;
    const off = Boolean(disabled || loading);
    return (
      <>
        <button
          type="button"
          disabled={mocks.honorButtonDisabled ? off : false}
          data-was-disabled={off || undefined}
          aria-busy={loading || undefined}
          onClick={onClick}
          {...props}
        >
          {children}
        </button>
        {off && !loading && disabledReason ? (
          <span data-disabled-reason>{disabledReason}</span>
        ) : null}
      </>
    );
  },
  pkButtonVariants: () => "button",
}));
vi.mock("@/lib/prepkit/interview-browser", async () => {
  const React = await import("react");
  const actual = await vi.importActual<
    typeof import("@/lib/prepkit/interview-browser")
  >("@/lib/prepkit/interview-browser");
  return {
    useChat: actual.useChat,
    InterviewKeyEntry: (
      props: React.ComponentProps<typeof actual.InterviewKeyEntry>,
    ) =>
      mocks.realKeyEntry ? (
        <actual.InterviewKeyEntry {...props} />
      ) : (
        <MockKeyEntry {...props} />
      ),
  };
  function MockKeyEntry({
    onConnection,
    onTestOutcome,
    disabled,
  }: React.ComponentProps<typeof actual.InterviewKeyEntry>) {
    mocks.keyOnOutcome = onTestOutcome as (value: string | null) => void;
    React.useEffect(() => {
      mocks.keyOnConnection = onConnection as (value: unknown) => void;
      onConnection(
        mocks.connectionEnabled
          ? ({
              turn: mocks.turn,
              report: mocks.report,
              sanitize: mocks.sanitize,
            } as never)
          : null,
      );
    }, [onConnection]);
    return <div data-testid="key-entry" data-disabled={disabled} />;
  }
});
vi.mock("@/lib/trpc/client", () => {
  const utils = {
    client: {
      interview: {
        create: { mutate: mocks.create },
        read: { query: mocks.read },
        prepare: { mutate: mocks.prepare },
        complete: { mutate: mocks.complete },
        release: { mutate: mocks.release },
        finish: { mutate: mocks.finish },
      },
      companyQuestions: {
        randomQuestion: { query: mocks.randomQuestion },
      },
    },
  };
  return {
    trpc: {
      useUtils: () => utils,
      companyQuestions: {
        questionCatalog: {
          useQuery: (input: { mode?: string; page?: number }) => ({
            data: mocks.catalogError
              ? undefined
              : {
                  items: mocks.catalog.filter(
                    (item) => !input.mode || item.mode === input.mode,
                  ),
                  total: mocks.catalog.filter(
                    (item) => !input.mode || item.mode === input.mode,
                  ).length,
                  page: input.page ?? 1,
                  pageCount: 1,
                },
            isError: mocks.catalogError,
            isLoading: false,
            refetch: vi.fn(),
          }),
        },
      },
      interview: {
        models: {
          useQuery: () => ({
            // P2.4: the router returns the shared eligible catalog.
            data: mocks.models
              ? {
                  models: mocks.models.map((id) => ({
                    id,
                    label: `Label ${id}`,
                    inputPricePer1k: "0.002",
                    outputPricePer1k: "0.01",
                    contextLength: 8192,
                    outputLimit: "max_tokens",
                    recommended: false,
                  })),
                  stale: false,
                  fetchedAt: "2026-10-03T00:00:00.000Z",
                }
              : undefined,
            isError: mocks.modelsError,
            refetch: mocks.modelsRefetch,
          }),
        },
      },
    },
  };
});
vi.mock("@ai-sdk/react", async () => {
  const React = await import("react");
  return {
    useChat: (options: {
      transport: {
        reconnectToStream: () => Promise<unknown>;
        sendMessages: (input: {
          abortSignal?: AbortSignal;
        }) => Promise<ReadableStream<Record<string, unknown>>>;
      };
      onError: () => void;
      onFinish: () => void;
    }) => {
      const [messages, setMessagesState] = React.useState<any[]>([]);
      const setMessages = React.useCallback((next: any[]) => {
        mocks.setMessages(next);
        setMessagesState(
          mocks.addNonTextPart
            ? [
                ...next,
                {
                  id: "non-text",
                  role: "assistant",
                  parts: [{ type: "file", url: "about:blank" }],
                },
              ]
            : next,
        );
      }, []);
      mocks.transport = options.transport;
      void options.transport.reconnectToStream();
      return {
        messages,
        setMessages,
        clearError: mocks.clearError,
        stop: mocks.stop,
        sendMessage: async () => {
          try {
            const stream = await options.transport.sendMessages({
              abortSignal: mocks.useAbortSignal
                ? new AbortController().signal
                : undefined,
            });
            const reader = stream.getReader();
            let id = "streamed";
            let text = "";
            for (;;) {
              const item = await reader.read();
              if (item.done) break;
              if (item.value.type === "start")
                id = String(item.value.messageId);
              if (item.value.type === "text-delta")
                text += String(item.value.delta);
            }
            setMessagesState((current) => [
              ...current,
              { id, role: "assistant", parts: [{ type: "text", text }] },
            ]);
            options.onFinish();
          } catch {
            options.onError();
          }
        },
      };
    },
  };
});

import {
  ANONYMOUS_STATE_TTL_MS,
  clearAnonymousState,
  readAnonymousHandoff,
  saveAnonymousState,
} from "@/lib/prepkit/anonymous-state";

import { readFileSync } from "node:fs";

import { practiceClientMessages } from "@/lib/i18n/practice-messages";

import { Practice } from "./practice";

const sessionId = "11111111-1111-4111-8111-111111111111";
const requestId = "22222222-2222-4222-8222-222222222222";
const companies = [
  {
    id: "company-id",
    slug: "synthetic-company",
    name: "Synthetic Company",
    allowsAI: "unknown" as const,
    policyStale: true,
    verificationStatus: "verified" as const,
    policySourceUrl: "https://example.invalid/policy",
    sourcePublishedAt: "2026-01-02T00:00:00.000Z",
  },
];

function active(overrides: Record<string, unknown> = {}) {
  return {
    session: {
      id: sessionId,
      mode: "technical",
      persona: "neutral",
      language: "en",
      companyId: "company-id",
      provider: "openrouter",
      model: "recorded/text",
      status: "active",
      startedAt: new Date("2026-09-28T00:00:00.000Z"),
      endedAt: null,
    },
    transcript: [] as Array<{
      id: string;
      role: "user" | "assistant";
      content: string;
    }>,
    pendingAttempt: null,
    report: null,
    system: "Synthetic fixed system",
    companyPolicy: { allowsAI: "unknown", stale: true },
    disclosureKey: "prepkit.companies.policy.confirmWithRecruiter",
    ...overrides,
  };
}

function renderPractice(
  props: Partial<React.ComponentProps<typeof Practice>> = {},
) {
  return render(
    createElement(
      Fragment,
      null,
      createElement(Practice, {
        locale: "en",
        owner: "member-35",
        companies,
        company: "synthetic-company",
        role: "Software engineer",
        ...props,
      }),
    ),
  );
}

async function waitReady() {
  await waitFor(() =>
    expect(screen.queryByText("loading")).not.toBeInTheDocument(),
  );
}

// Setup advances through question, settings, connection and final review.
function toSettings() {
  fireEvent.click(
    screen.getByRole("button", { name: "setupFlow.next.question" }),
  );
}
function toConnect() {
  if (screen.queryByRole("button", { name: "setupFlow.next.question" }))
    toSettings();
  fireEvent.click(
    screen.getByRole("button", { name: "setupFlow.next.settings" }),
  );
}

function toReview() {
  if (
    screen.queryByRole("button", { name: "setupFlow.next.question" }) ||
    screen.queryByRole("button", { name: "setupFlow.next.settings" })
  )
    toConnect();
  const next = screen.queryByRole("button", { name: "wizard.nextReview" });
  if (next) fireEvent.click(next);
}

async function startSession() {
  toReview();
  fireEvent.click(screen.getByRole("button", { name: "start" }));
  await waitFor(() => expect(screen.getByLabelText("answer")).toBeVisible());
}

/** P1-10: the home-draft banner is a notice in the SF.12 notice area. */
function queryDraftNotice(): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    '[data-notice-id="practice-landing-draft"]',
  );
}
async function findDraftNotice(title: string): Promise<HTMLElement> {
  return waitFor(() => {
    const notice = queryDraftNotice();
    expect(notice).not.toBeNull();
    expect(within(notice as HTMLElement).getByText(title)).toBeVisible();
    return notice as HTMLElement;
  });
}

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.clearAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  history.replaceState(null, "", "/en/member/interviews");
  mocks.online = true;
  mocks.searchSession = null;
  mocks.models = ["recorded/text"];
  mocks.modelsError = false;
  mocks.connectionEnabled = true;
  mocks.useAbortSignal = false;
  mocks.addNonTextPart = false;
  mocks.honorButtonDisabled = true;
  mocks.transport = null;
  mocks.keyOnConnection = null;
  mocks.keyOnOutcome = null;
  mocks.realKeyEntry = false;
  mocks.catalog = [];
  mocks.catalogError = false;
  mocks.randomQuestion.mockReset();
  mocks.exportHandler = null;
  mocks.sendHandler = null;
  mocks.startHandler = null;
  mocks.subset = null;
  mocks.misses = [];
  mocks.session = active();
  mocks.read.mockImplementation(async () => mocks.session);
  mocks.create.mockResolvedValue({ session: { id: sessionId } });
  mocks.prepare.mockResolvedValue({
    session: { model: "recorded/text" },
    system: "Synthetic fixed system",
    transcript: [],
  });
  mocks.complete.mockImplementation(async (input: { content: string }) => {
    const current = mocks.session ?? active();
    mocks.session = {
      ...current,
      transcript: [
        { id: "user-turn", role: "user", content: "My answer" },
        { id: "assistant-turn", role: "assistant", content: input.content },
      ],
    };
    return { accepted: true };
  });
  mocks.release.mockResolvedValue({ released: true });
  mocks.finish.mockImplementation(async ({ report }: { report: unknown }) => {
    const current = mocks.session ?? active();
    mocks.session = {
      ...current,
      session: {
        ...current.session,
        status: "completed",
        endedAt: new Date("2026-09-28T00:01:00.000Z"),
      },
      report: { report },
    };
    return { accepted: true };
  });
  mocks.turn.mockImplementation(
    async ({ onText }: { onText?: (value: string) => void }) => {
      onText?.("One ");
      onText?.("One question?");
      return "One question?";
    },
  );
  mocks.sanitize.mockImplementation((text: string) =>
    text.replace(/sk-[A-Za-z0-9_-]{20,}/g, "[REDACTED]"),
  );
  mocks.report.mockResolvedValue({
    correctness: {
      status: "not_assessed",
      score: null,
      evidence: [],
      tips: [],
    },
    communication: {
      status: "assessed",
      score: 3,
      evidence: [{ turnId: "user-turn", excerpt: "My answer" }],
      tips: ["Use one concrete example"],
    },
    tradeoffs: { status: "not_assessed", score: null, evidence: [], tips: [] },
    ai_fluency: { status: "not_assessed", score: null, evidence: [], tips: [] },
    notAssessed: ["correctness", "tradeoffs", "ai_fluency"],
  });
  mocks.modelsRefetch.mockResolvedValue({ data: mocks.models });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(URL, "createObjectURL");
  // An export schedules a delayed revoke that can outlive its test; keep a
  // harmless stub instead of deleting it so the late timer cannot throw.
  Object.defineProperty(URL, "revokeObjectURL", {
    value: () => undefined,
    configurable: true,
  });
});

describe("practice setup and session", () => {
  it("renders provider availability, pickers, policy and prefill", async () => {
    const { container } = renderPractice();
    await waitReady();
    fireEvent.click(screen.getByRole("radio", { name: "modes.behavioral" }));
    fireEvent.click(screen.getByRole("radio", { name: "personas.supportive" }));
    toSettings();
    // P1-9: the policy sits inline under Target company.
    const policy = screen.getByRole("region", {
      name: /Synthetic Company\s*:\s*policy/,
    });
    expect(policy).toHaveAttribute("data-practice-policy", "inline");
    expect(
      within(policy).getByRole("link", { name: /source/ }),
    ).toHaveAttribute("href", "https://example.invalid/policy");
    expect(within(policy).getByText("recruiterNotice")).toBeVisible();

    // Step 1: the mode belongs to the question.

    // Step 2 keeps the company, target role and language.

    expect(container.querySelector("select[dir=ltr]")).toBeNull();
    expect(screen.getByLabelText("role")).toHaveValue("Software engineer");
    fireEvent.change(screen.getByLabelText("language"), {
      target: { value: "ar" },
    });
    fireEvent.click(screen.getByRole("button", { name: "wizard.noCompany" }));
    fireEvent.change(screen.getByLabelText("role"), {
      target: { value: `Role sk-${"x".repeat(24)}` },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "setupFlow.next.settings" }),
    );
    // Step 3: P2.7 OpenRouter is the usable provider; the rest are not
    // selectable. P2.9 prices and the key test target.
    expect(
      container.querySelector("[data-practice-provider-current]"),
    ).toHaveAttribute("data-practice-provider-current", "openrouter");
    expect(screen.getByRole("combobox", { name: "model" })).toHaveValue(
      "Label recorded/text",
    );
    // P1-11: only OpenRouter is shown, with a "coming soon" line.
    expect(
      container.querySelectorAll("[data-practice-provider-unavailable]"),
    ).toHaveLength(0);
    expect(
      container.querySelector("[data-practice-provider-more]"),
    ).toHaveAccessibleDescription(/moreHelp/);

    expect(screen.getByTestId("key-entry")).toBeVisible();
    toReview();
    // P2.9: the estimate is visible on the Start step, not folded away.
    const cost = container.querySelector("[data-practice-cost]");
    expect(cost).toBeVisible();
    expect(cost?.closest("details")).toBeNull();
    expect(
      container.querySelector("[data-practice-cost-input]"),
    ).toHaveTextContent("$2.00");
    fireEvent.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalled());
    expect(mocks.create.mock.calls[0]?.[0]).toMatchObject({
      mode: "behavioral",
      persona: "supportive",
      language: "ar",
      companyId: null,
      provider: "openrouter",
      model: "recorded/text",
    });
    expect(sessionStorage.getItem("prepkit.practice.member-35")).not.toContain(
      `sk-${"x".repeat(24)}`,
    );
    expect(location.search).toContain(`session=${sessionId}`);
  });

  it("streams one question, commits it, reports with not-assessed markers, and exports Markdown", async () => {
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    const createUrl = vi.fn(() => "blob:practice");
    const revoke = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      value: createUrl,
      configurable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      value: revoke,
      configurable: true,
    });
    renderPractice();
    await waitReady();
    toConnect();
    toReview();
    fireEvent.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() => expect(screen.getByLabelText("answer")).toBeVisible());
    fireEvent.change(screen.getByLabelText("answer"), {
      target: { value: "My answer" },
    });
    fireEvent.keyDown(screen.getByLabelText("answer"), {
      key: "Enter",
      ctrlKey: true,
      nativeEvent: { isComposing: false },
    });
    await waitFor(() => expect(mocks.complete).toHaveBeenCalled());
    expect(mocks.prepare).toHaveBeenCalledWith(
      expect.objectContaining({ content: "My answer" }),
    );
    expect(mocks.turn).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText("One question?", { selector: "span" }),
    ).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "finish" }));
    await waitFor(() => expect(mocks.finish).toHaveBeenCalled());
    // Prompt 53: the summary table repeats each result beside its heading.
    const summary = screen.getByRole("table", {
      name: "reportTable.caption",
    });
    expect(summary).toBeVisible();
    expect(within(summary).getAllByRole("columnheader")).toHaveLength(2);
    expect(within(summary).getAllByRole("rowheader")).toHaveLength(4);
    expect(within(summary).getAllByRole("row")).toHaveLength(5);
    expect(screen.getAllByText(/notAssessed/)).toHaveLength(6);
    const scores = screen.getAllByText(/score:3/);
    expect(scores).toHaveLength(2);
    for (const score of scores) expect(score).toBeVisible();
    expect(
      screen.getByText("My answer", { selector: "blockquote" }),
    ).toBeVisible();
    expect(screen.getByText("Use one concrete example")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "export" }));
    expect(createUrl).toHaveBeenCalledWith(expect.any(Blob));
    expect(click).toHaveBeenCalled();
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 1010));
    });
    expect(revoke).toHaveBeenCalledWith("blob:practice");
  });

  it("announces a streamed sentence in one polite batch and clears it after save", async () => {
    let finishTurn: ((value: string) => void) | undefined;
    let finishSave: (() => void) | undefined;
    mocks.turn.mockImplementation(
      ({ onText }: { onText?: (value: string) => void }) =>
        new Promise<string>((resolve) => {
          onText?.("A sufficiently long streamed sentence.");
          finishTurn = resolve;
        }),
    );
    mocks.complete.mockImplementation(
      () =>
        new Promise<{ accepted: boolean }>((resolve) => {
          finishSave = () => resolve({ accepted: true });
        }),
    );
    renderPractice();
    await waitReady();
    await startSession();
    const answer = screen.getByLabelText("answer");
    expect(answer).toHaveAttribute(
      "aria-keyshortcuts",
      "Control+Enter Meta+Enter",
    );
    fireEvent.change(answer, { target: { value: "My answer" } });
    fireEvent.click(screen.getByRole("button", { name: "send" }));

    const log = screen.getByRole("log");
    const live = document.querySelector(
      '.sr-only[aria-live="polite"][aria-atomic="true"]',
    );
    expect(live).not.toBeNull();
    await waitFor(() =>
      expect(live).toHaveTextContent("A sufficiently long streamed sentence."),
    );
    expect(log).toHaveAttribute("aria-busy", "true");
    expect(
      screen
        .getAllByRole("status")
        .some((status) => status.textContent?.includes("states.streaming")),
    ).toBe(true);

    await act(async () =>
      finishTurn?.("A sufficiently long streamed sentence."),
    );
    await waitFor(() => expect(mocks.complete).toHaveBeenCalled());
    await act(async () => finishSave?.());
    await waitFor(() => expect(live).toHaveTextContent(""));
    expect(log).toHaveAttribute("aria-busy", "false");
  });

  it("resumes the server transcript and preserved draft without a credential in storage", async () => {
    mocks.searchSession = sessionId;
    mocks.session = active({
      transcript: [
        { id: "turn-1", role: "assistant", content: "Resume question?" },
      ],
    });
    sessionStorage.setItem(
      "prepkit.practice.member-35",
      JSON.stringify({ sessionId, draft: "Preserved draft", attempt: null }),
    );
    renderPractice();
    await waitFor(() =>
      expect(screen.getByText("Resume question?")).toBeVisible(),
    );
    expect(screen.getByLabelText("answer")).toHaveValue("Preserved draft");
    expect(screen.getByTestId("key-entry")).toBeVisible();
    expect(sessionStorage.getItem("prepkit.practice.member-35")).not.toMatch(
      /providerKey|authorization|sk-/i,
    );
  });

  it("uses a fixed timer and stops an in-flight provider request", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-28T00:01:05.000Z"));
    let settle: (() => void) | undefined;
    mocks.turn.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          settle = () => resolve("Question?");
        }),
    );
    renderPractice();
    await act(async () => {});
    toConnect();
    toReview();
    fireEvent.click(screen.getByRole("button", { name: "start" }));
    await act(async () => {});
    expect(screen.getByRole("timer")).toHaveTextContent("1:05");
    fireEvent.change(screen.getByLabelText("answer"), {
      target: { value: "Answer" },
    });
    fireEvent.click(screen.getByRole("button", { name: "send" }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "stop" }));
    expect(mocks.stop).toHaveBeenCalled();
    settle?.();
    await act(async () => {});
  });
});

describe("practice recovery and gates", () => {
  it("reports a rate limit on start and keeps the setup", async () => {
    mocks.create.mockRejectedValue({
      data: { prepkitHint: "RATE_LIMITED", code: "TOO_MANY_REQUESTS" },
    });
    renderPractice();
    await waitReady();
    toConnect();
    toReview();
    fireEvent.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("errors.rate"),
    );
    expect(screen.getByText("setup")).toBeVisible();
    expect(location.search).toBe("");
  });

  it("covers the defensive disconnected and invalid-answer paths", async () => {
    mocks.honorButtonDisabled = false;
    renderPractice();
    await waitReady();
    toConnect();
    toReview();
    // Prompt 70 P2-4: Next no longer passes without a key, so the key is
    // dropped on the review step to reach the defensive Start path.
    act(() => mocks.keyOnConnection?.(null));
    fireEvent.click(screen.getByRole("button", { name: "start" }));
    expect(screen.getByRole("alert")).toHaveTextContent("errors.validation");

    mocks.connectionEnabled = true;
    fireEvent.click(screen.getByRole("button", { name: "reload" }));
    await waitFor(() => expect(mocks.modelsRefetch).toHaveBeenCalled());
  });

  it("renders current verified policy states without optional evidence", async () => {
    const current = [
      {
        ...companies[0]!,
        allowsAI: "yes" as const,
        policyStale: false,
        policySourceUrl: "",
        sourcePublishedAt: "",
      },
    ];
    renderPractice({ companies: current, company: "company-id" });
    await waitReady();
    toSettings();
    expect(screen.getByText("allowsAI.yes")).toBeVisible();
    expect(
      screen.queryByRole("link", { name: "source" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("time")).not.toBeInTheDocument();
  });

  it("surfaces sessionStorage refusal without losing the setup", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked");
    });
    renderPractice();
    await waitReady();
    toSettings();
    fireEvent.change(screen.getByLabelText("role"), { target: { value: "" } });
    await startSession();
    expect(screen.getByRole("alert")).toHaveTextContent("errors.storage");
    expect(mocks.create).toHaveBeenCalled();
  });

  it("releases a recovered pending server attempt before a new provider call", async () => {
    mocks.searchSession = sessionId;
    mocks.session = active({
      pendingAttempt: { requestId, content: "Recovered pending answer" },
    });
    renderPractice();
    await waitFor(() =>
      expect(screen.getByLabelText("answer")).toHaveValue(
        "Recovered pending answer",
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "send" }));
    await waitFor(() => expect(mocks.complete).toHaveBeenCalled());
    expect(mocks.release).toHaveBeenCalledWith({ sessionId, requestId });
  });

  it("retries only server acknowledgement for a locally saved response", async () => {
    mocks.searchSession = sessionId;
    sessionStorage.setItem(
      "prepkit.practice.member-35",
      JSON.stringify({
        sessionId,
        draft: "My answer",
        attempt: { requestId, draft: "My answer", response: "Saved question?" },
      }),
    );
    renderPractice();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "retrySave" })).toBeVisible(),
    );
    fireEvent.click(screen.getByRole("button", { name: "retrySave" }));
    await waitFor(() => expect(mocks.complete).toHaveBeenCalled());
    expect(mocks.turn).not.toHaveBeenCalled();
    expect(mocks.complete).toHaveBeenCalledWith({
      sessionId,
      requestId,
      content: "Saved question?",
    });
  });

  it("maps unexpected prepare errors and reloads the active session", async () => {
    mocks.prepare.mockRejectedValue({ data: { code: "TOO_MANY_REQUESTS" } });
    renderPractice();
    await waitReady();
    await startSession();
    fireEvent.change(screen.getByLabelText("answer"), {
      target: { value: "Answer" },
    });
    fireEvent.click(screen.getByRole("button", { name: "send" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("errors.rate"),
    );
    fireEvent.click(screen.getByRole("button", { name: "reload" }));
    await waitFor(() => expect(mocks.modelsRefetch).toHaveBeenCalled());
    expect(mocks.read).toHaveBeenCalledWith({ sessionId });
  });

  it("rejects non-monotonic streaming snapshots", async () => {
    mocks.turn.mockImplementation(
      async ({ onText }: { onText: (text: string) => void }) => {
        onText("prefix");
        onText("different");
        return "different";
      },
    );
    renderPractice();
    await waitReady();
    await startSession();
    fireEvent.change(screen.getByLabelText("answer"), {
      target: { value: "Answer" },
    });
    fireEvent.click(screen.getByRole("button", { name: "send" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("errors.provider"),
    );
  });

  it("covers abort-signal composition and invalid sanitization inside the runner", async () => {
    let answerCalls = 0;
    mocks.sanitize.mockImplementation((text: string) => {
      if (text === "Answer" && ++answerCalls === 2) return " ";
      return text;
    });
    renderPractice();
    await waitReady();
    await startSession();
    fireEvent.change(screen.getByLabelText("answer"), {
      target: { value: "Answer" },
    });
    await act(async () => {
      const stream = await mocks.transport?.sendMessages({
        abortSignal: undefined,
      });
      await expect(stream?.getReader().read()).rejects.toThrow();
    });
    expect(answerCalls).toBeGreaterThanOrEqual(2);
  });

  it("composes an upstream abort signal and fails it closed", async () => {
    renderPractice();
    await waitReady();
    await startSession();
    fireEvent.change(screen.getByLabelText("answer"), {
      target: { value: "Answer" },
    });
    const stream = await mocks.transport?.sendMessages({
      abortSignal: new AbortController().signal,
    });
    await expect(stream?.getReader().read()).rejects.toThrow("practice");
  });

  it("fails the transport closed when invoked without a current session", async () => {
    renderPractice({ companies: [], company: "" });
    await waitReady();
    await act(async () => {
      const stream = await mocks.transport?.sendMessages({});
      await expect(stream?.getReader().read()).rejects.toThrow();
    });
  });

  it("uses local redaction when a resumed session has no provider connection", async () => {
    mocks.connectionEnabled = false;
    mocks.searchSession = sessionId;
    renderPractice();
    await waitFor(() => expect(screen.getByLabelText("answer")).toBeVisible());
    fireEvent.change(screen.getByLabelText("answer"), {
      target: { value: `before sk-${"x".repeat(24)} after` },
    });
    expect(screen.getByLabelText("answer")).toHaveValue(
      "before [REDACTED] after",
    );
  });

  it("ignores non-text chat parts and missing rubric criteria", async () => {
    mocks.addNonTextPart = true;
    mocks.searchSession = sessionId;
    mocks.session = active({
      transcript: [
        { id: "assistant", role: "assistant", content: "Question?" },
      ],
      session: { ...active().session, status: "completed" },
      report: {
        report: {
          correctness: {
            status: "not_assessed",
            score: null,
            evidence: [],
            tips: [],
          },
        },
      },
    });
    renderPractice();
    await waitFor(() => expect(screen.getByText("Question?")).toBeVisible());
    expect(screen.getAllByText(/notAssessed/)).toHaveLength(2);
  });

  it("renders the report footer once under strict effects", async () => {
    mocks.searchSession = sessionId;
    mocks.session = active({
      session: { ...active().session, status: "completed" },
      transcript: [{ id: "user", role: "user", content: "Evidence" }],
      report: {
        report: {
          correctness: {
            status: "not_assessed",
            score: null,
            evidence: [],
            tips: [],
          },
        },
      },
    });
    const view = render(
      <StrictMode>
        {createElement(Practice, {
          locale: "en",
          owner: "member-35",
          companies,
          company: "synthetic-company",
          role: "Software engineer",
          reportFooter: <div>newsletter-footer</div>,
        })}
      </StrictMode>,
    );
    await waitFor(() =>
      expect(screen.getByText("newsletter-footer")).toBeVisible(),
    );
    view.rerender(
      <StrictMode>
        {createElement(Practice, {
          locale: "en",
          owner: "member-35",
          companies,
          company: "synthetic-company",
          role: "Software engineer",
          reportFooter: <div>newsletter-footer</div>,
        })}
      </StrictMode>,
    );
    expect(screen.getByText("newsletter-footer")).toBeVisible();
  });

  it.each([
    [new Error("provider private detail"), "provider"],
    [{ data: { code: "CONFLICT" } }, "conflict"],
  ])("normalizes report failure as %s", async (failure, kind) => {
    if (kind === "provider") mocks.report.mockRejectedValue(failure);
    else mocks.finish.mockRejectedValue(failure);
    mocks.session = active({
      transcript: [{ id: "user", role: "user", content: "Evidence" }],
    });
    renderPractice();
    await waitReady();
    await startSession();
    fireEvent.click(screen.getByRole("button", { name: "finish" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(`errors.${kind}`),
    );
  });

  it("releases pending work before finishing a report", async () => {
    mocks.searchSession = sessionId;
    mocks.session = active({
      transcript: [{ id: "user", role: "user", content: "Evidence" }],
      pendingAttempt: { requestId, content: "Pending" },
    });
    renderPractice();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "finish" })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "finish" }));
    await waitFor(() => expect(mocks.finish).toHaveBeenCalled());
    expect(mocks.release).toHaveBeenCalledWith({ sessionId, requestId });
  });

  it("discards an expired saved response during conflict recovery", async () => {
    mocks.honorButtonDisabled = false;
    mocks.searchSession = sessionId;
    sessionStorage.setItem(
      "prepkit.practice.member-35",
      JSON.stringify({
        sessionId,
        draft: "Answer",
        attempt: { requestId, draft: "Answer", response: "Expired response" },
      }),
    );
    renderPractice();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "finish" })).toBeVisible(),
    );
    fireEvent.click(screen.getByRole("button", { name: "finish" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("errors.conflict"),
    );
    fireEvent.click(screen.getByRole("button", { name: "reload" }));
    await waitFor(() =>
      expect(mocks.release).toHaveBeenCalledWith({ sessionId, requestId }),
    );
  });

  it("maps reload failures safely", async () => {
    mocks.session = active({
      transcript: [{ id: "user-turn", role: "user", content: "My answer" }],
    });
    mocks.searchSession = sessionId;
    mocks.read
      .mockResolvedValueOnce(mocks.session)
      .mockResolvedValueOnce(mocks.session)
      .mockRejectedValueOnce({ data: { code: "NOT_FOUND" } });
    mocks.finish.mockRejectedValueOnce({ data: { code: "CONFLICT" } });
    renderPractice();
    await screen.findByRole("button", { name: "finish" });
    fireEvent.click(screen.getByRole("button", { name: "finish" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "reload" })).toBeVisible(),
    );
    fireEvent.click(screen.getByRole("button", { name: "reload" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("errors.gone"),
    );
  });

  it("retries create idempotently and replaces the request after settings change", async () => {
    mocks.models = ["recorded/text", "recorded/second"];
    mocks.create
      .mockRejectedValueOnce({ data: { code: "CONFLICT" } })
      .mockRejectedValueOnce({ data: { code: "CONFLICT" } })
      .mockResolvedValueOnce({ session: { id: sessionId } });
    renderPractice({ role: "" });
    await waitReady();
    toConnect();
    const combobox = screen.getByRole("combobox", { name: "model" });
    fireEvent.change(combobox, { target: { value: "second" } });
    fireEvent.click(screen.getByRole("option", { name: /recorded\/second/ }));
    expect(combobox).toHaveValue("Label recorded/second");

    toReview();
    fireEvent.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(mocks.create.mock.calls[0]?.[0].model).toBe("recorded/second");
    const firstId = mocks.create.mock.calls[0]?.[0].requestId;
    toReview();
    fireEvent.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2));
    expect(mocks.create.mock.calls[1]?.[0].requestId).toBe(firstId);
    // The editable summary returns to step 1; settings and model are kept.
    fireEvent.click(
      screen.getByRole("button", {
        name: "wizard.editLine:mode",
      }),
    );
    fireEvent.click(screen.getByRole("radio", { name: "modes.genai" }));
    toConnect();
    toReview();
    fireEvent.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(3));
    expect(mocks.create.mock.calls[2]?.[0].requestId).not.toBe(firstId);
    expect(sessionStorage.getItem("prepkit.practice.member-35")).toContain(
      "generalRole",
    );
  });

  it("allows repeated catalog retries without starting a provider session", async () => {
    mocks.models = undefined;
    mocks.modelsError = true;
    renderPractice();
    await waitReady();
    toConnect();
    const retry = screen.getByRole("button", { name: "retry" });
    fireEvent.click(retry);
    fireEvent.click(retry);
    await waitFor(() =>
      expect(mocks.modelsRefetch.mock.calls.length).toBeGreaterThan(1),
    );
  });

  it("ignores a late resume result after unmount and aborts active work", async () => {
    mocks.searchSession = sessionId;
    let resolveRead: ((value: unknown) => void) | undefined;
    mocks.read.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRead = resolve;
        }),
    );
    const view = renderPractice();
    view.unmount();
    await act(async () => resolveRead?.(active()));
    expect(mocks.setMessages).not.toHaveBeenCalled();
  });

  it("handles keyboard variants and connection races defensively", async () => {
    mocks.honorButtonDisabled = false;
    renderPractice();
    await waitReady();
    await startSession();
    const answer = screen.getByLabelText("answer");
    fireEvent.change(answer, { target: { value: "Answer" } });
    fireEvent.keyDown(answer, { key: "A", ctrlKey: true });
    fireEvent.keyDown(answer, {
      key: "Enter",
      metaKey: true,
      nativeEvent: { isComposing: true },
    });
    expect(mocks.complete).not.toHaveBeenCalled();
    await act(async () => {
      mocks.keyOnConnection?.(null);
      fireEvent.click(screen.getByRole("button", { name: "send" }));
      fireEvent.click(screen.getByRole("button", { name: "finish" }));
      await Promise.resolve();
    });
    expect(mocks.complete).not.toHaveBeenCalled();
  });

  it("fails closed if the credential disappears between render and send", async () => {
    mocks.honorButtonDisabled = false;
    renderPractice();
    await waitReady();
    await startSession();
    fireEvent.change(screen.getByLabelText("answer"), {
      target: { value: "Answer" },
    });
    await act(async () => {
      mocks.keyOnConnection?.(null);
      mocks.sendHandler?.();
      await Promise.resolve();
    });
    expect(screen.getByRole("alert")).toHaveTextContent("errors.validation");
    expect(mocks.complete).not.toHaveBeenCalled();
  });

  it("uses an empty model only when the server catalog has no fallback", async () => {
    mocks.models = undefined;
    mocks.modelsError = true;
    mocks.honorButtonDisabled = false;
    renderPractice();
    await waitReady();
    toConnect();
    toReview();
    fireEvent.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalled());
    expect(mocks.create.mock.calls[0]?.[0]).toMatchObject({ model: "" });
  });

  it("drops the opening draft if the credential is cleared while create is pending", async () => {
    let resolveCreate: ((value: unknown) => void) | undefined;
    mocks.create.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );
    renderPractice();
    await waitReady();
    toConnect();
    toReview();
    fireEvent.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalled());
    act(() => mocks.keyOnConnection?.(null));
    await act(async () => resolveCreate?.({ session: { id: sessionId } }));
    await waitFor(() => expect(mocks.read).toHaveBeenCalledWith({ sessionId }));
    expect(sessionStorage.getItem("prepkit.practice.member-35")).toContain(
      '"draft":""',
    );
  });

  it("keeps finish enabled for a saved attempt that has no provider response", async () => {
    mocks.searchSession = sessionId;
    sessionStorage.setItem(
      "prepkit.practice.member-35",
      JSON.stringify({
        sessionId,
        draft: "Answer",
        attempt: { requestId, draft: "Answer" },
      }),
    );
    mocks.session = active({
      transcript: [{ id: "user", role: "user", content: "Evidence" }],
    });
    renderPractice();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "finish" })).toBeEnabled(),
    );
  });

  it("returns safely when export is invoked after the session is cleared", async () => {
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    Object.defineProperty(URL, "createObjectURL", {
      value: vi.fn(() => "blob:practice"),
      configurable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      value: vi.fn(),
      configurable: true,
    });
    renderPractice();
    await waitReady();
    await startSession();
    fireEvent.click(screen.getByRole("button", { name: "export" }));
    fireEvent.click(screen.getByRole("button", { name: "newSession" }));
    expect(() => mocks.exportHandler?.()).not.toThrow();
  });
});

describe("landing draft handoff (prompt 61)", () => {
  const workKey = "prepkit.practice.member-35";
  const draft = {
    mode: "behavioral",
    questionId: "landing:behavioral",
    question: "Tell me about a disagreement.",
    answer: "We wrote down both options and used data to decide.",
  };
  const message = `landingDraft:${draft.question}/${draft.answer}`;

  beforeEach(() => {
    clearAnonymousState();
    localStorage.clear();
    // An earlier export test leaves a delayed revoke timer behind.
    Object.defineProperty(URL, "revokeObjectURL", {
      value: vi.fn(),
      configurable: true,
    });
  });
  afterEach(() => {
    clearAnonymousState();
    localStorage.clear();
  });

  it("shows the carried answer before a key is connected and clears the handoff only after saving it", async () => {
    mocks.connectionEnabled = false;
    saveAnonymousState("interviewDraft", draft);
    const { unmount } = renderPractice({ landingDraft: true });
    await waitReady();
    expect(await screen.findByDisplayValue(message)).toBeVisible();
    expect(
      screen.getByRole("radio", { name: "modes.behavioral" }),
    ).toBeChecked();
    toConnect();
    // Prompt 70 P2-4: Next stays enabled; pressing it keeps the step.
    fireEvent.click(screen.getByRole("button", { name: "wizard.nextReview" }));
    expect(
      screen.getByRole("button", { name: "wizard.nextReview" }),
    ).toBeEnabled();
    expect(JSON.parse(sessionStorage.getItem(workKey) ?? "{}").draft).toBe(
      message,
    );
    expect(readAnonymousHandoff("interviewDraft")).toBeNull();
    expect(await screen.findByText("handoff.kept")).toBeInTheDocument();
    expect(window.location.href).not.toContain("disagreement");
    expect(mocks.prepare).not.toHaveBeenCalled();
    // Editable before the key: edits stay in this tab, with local redaction.
    fireEvent.change(screen.getByLabelText("handoff.firstMessage"), {
      target: { value: `${message} edited` },
    });
    expect(JSON.parse(sessionStorage.getItem(workKey) ?? "{}").draft).toBe(
      `${message} edited`,
    );
    // A refresh restores the same text from this tab, with no second offer.
    unmount();
    renderPractice({ landingDraft: true });
    await waitReady();
    expect(await screen.findByDisplayValue(`${message} edited`)).toBeVisible();
    expect(screen.queryByRole("button", { name: "handoff.use" })).toBeNull();
  });

  it("asks before replacing an unsent composer draft and keeps both until the member chooses", async () => {
    sessionStorage.setItem(
      workKey,
      JSON.stringify({
        sessionId: null,
        draft: "My unsent work",
        attempt: null,
      }),
    );
    saveAnonymousState("interviewDraft", draft);
    renderPractice({ landingDraft: true });
    await waitReady();
    const choice = await findDraftNotice("handoff.conflict");
    expect(within(choice).getByText(draft.answer)).toBeVisible();
    expect(screen.getByDisplayValue("My unsent work")).toBeVisible();
    await startSession();
    expect(screen.getByLabelText("answer")).toHaveValue("My unsent work");
    expect(readAnonymousHandoff("interviewDraft")).toEqual(draft);
    // P1-6: the setup is technical, the draft answers a behavioral question.
    expect(
      within(queryDraftNotice() as HTMLElement).getByText(
        `handoff.savedFor:${draft.question}`,
      ),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "handoff.switch" }));
    expect(await screen.findByDisplayValue(message)).toBeVisible();
    expect(readAnonymousHandoff("interviewDraft")).toBeNull();
    expect(queryDraftNotice()).toBeNull();
  });

  it("offers the answer when this tab already has a saved session, and keeps that session on request", async () => {
    sessionStorage.setItem(
      workKey,
      JSON.stringify({ sessionId, draft: "", attempt: null }),
    );
    saveAnonymousState("interviewDraft", draft);
    renderPractice({ landingDraft: true });
    await waitFor(() => expect(screen.getByLabelText("answer")).toBeVisible());
    expect(await findDraftNotice("handoff.conflict")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "handoff.keep" }));
    expect(readAnonymousHandoff("interviewDraft")).toBeNull();
    expect(queryDraftNotice()).toBeNull();
    expect(screen.getByLabelText("answer")).toBeVisible();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("will not swap in the landing answer while a sent message is unresolved", async () => {
    sessionStorage.setItem(
      workKey,
      JSON.stringify({
        sessionId,
        draft: "",
        attempt: { requestId, draft: "Sent already" },
      }),
    );
    saveAnonymousState("interviewDraft", draft);
    renderPractice({ landingDraft: true });
    await waitFor(() => expect(screen.getByLabelText("answer")).toBeVisible());
    expect(screen.getByText("handoff.pendingAttempt")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "handoff.switch" }),
    ).toBeDisabled();
    mocks.honorButtonDisabled = false;
    fireEvent.click(screen.getByRole("button", { name: "handoff.switch" }));
    expect(readAnonymousHandoff("interviewDraft")).toEqual(draft);
    expect(screen.queryByDisplayValue(message)).toBeNull();
  });

  it("offers a matching waiting answer as is when Practice opens without the draft flag (P1-6)", async () => {
    saveAnonymousState("interviewDraft", draft);
    renderPractice({ initialMode: "behavioral" });
    await waitReady();
    const notice = await findDraftNotice("handoff.offer");
    expect(
      within(notice).queryByText(/handoff\.savedFor/),
    ).not.toBeInTheDocument();
    expect(within(notice).getByText(draft.answer)).toBeVisible();
    expect(
      within(notice).getByRole("button", { name: "handoff.use" }),
    ).toBeVisible();
    // Required and actionable: the notice has no dismiss button.
    expect(
      within(notice).queryByRole("button", { name: /dismiss/ }),
    ).toBeNull();
    // Choosing a catalog question makes it a different question: labelled.
    mocks.catalog = [
      {
        id: "61000000-0000-4000-8000-000000000123",
        slug: "conflict-story",
        title: "Conflict story",
        topicId: "behavioral",
        patternId: null,
        difficulty: "easy",
        mode: "behavioral",
        license: "mit",
        attribution: {
          party: "Synthetic Author",
          sourceUrl: "https://x.invalid",
        },
      },
    ];
    fireEvent.click(
      screen.getByRole("radio", { name: "setupFlow.source.catalog" }),
    );
    fireEvent.click(screen.getByRole("radio", { name: /Conflict story/ }));
    await findDraftNotice(`handoff.savedFor:${draft.question}`);
    expect(
      screen.getByRole("button", { name: "handoff.switch" }),
    ).toBeVisible();
  });

  it("labels a waiting answer for another question with that question (P1-6)", async () => {
    saveAnonymousState("interviewDraft", draft);
    renderPractice();
    await waitReady();
    expect(
      await findDraftNotice(`handoff.savedFor:${draft.question}`),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "handoff.use" })).toBeNull();
    expect(sessionStorage.getItem(workKey)).toBeNull();
    expect(
      screen.getByRole("radio", { name: "modes.technical" }),
    ).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "handoff.switch" }));
    expect(await screen.findByDisplayValue(message)).toBeVisible();
    expect(
      screen.getByRole("radio", { name: "modes.behavioral" }),
    ).toBeChecked();
    expect(readAnonymousHandoff("interviewDraft")).toBeNull();
  });

  it("discards an offered answer only when asked", async () => {
    saveAnonymousState("interviewDraft", draft);
    renderPractice();
    await waitReady();
    fireEvent.click(
      await screen.findByRole("button", { name: "handoff.discard" }),
    );
    expect(readAnonymousHandoff("interviewDraft")).toBeNull();
    expect(screen.queryByDisplayValue(message)).toBeNull();
  });

  it("keeps the handoff and explains recovery when this tab cannot save", async () => {
    saveAnonymousState("interviewDraft", draft);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked");
    });
    renderPractice({ landingDraft: true });
    await waitReady();
    expect(await screen.findByDisplayValue(message)).toBeVisible();
    expect(screen.getByText("handoff.storageBlocked")).toBeVisible();
    expect(readAnonymousHandoff("interviewDraft")).toEqual(draft);
    await startSession();
    expect(readAnonymousHandoff("interviewDraft")).toEqual(draft);
    expect(screen.getByLabelText("answer")).toHaveValue(message);
  });

  it("keeps the restored text across a failed start and retries without a duplicate", async () => {
    saveAnonymousState("interviewDraft", draft);
    renderPractice({ landingDraft: true });
    await waitReady();
    await screen.findByDisplayValue(message);
    expect(await screen.findAllByText("handoff.kept")).toHaveLength(1);
    mocks.create.mockRejectedValueOnce(new Error("network"));
    toConnect();
    toReview();
    fireEvent.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("errors.retry"),
    );
    expect(screen.getByDisplayValue(message)).toBeVisible();
    await startSession();
    expect(mocks.create).toHaveBeenCalledTimes(2);
    expect(mocks.create.mock.calls[0]?.[0].requestId).toBe(
      mocks.create.mock.calls[1]?.[0].requestId,
    );
    expect(mocks.create.mock.calls[1]?.[0].mode).toBe("behavioral");
    expect(screen.getByLabelText("answer")).toHaveValue(message);
    expect(mocks.prepare).not.toHaveBeenCalled();
    expect(mocks.complete).not.toHaveBeenCalled();
  });

  it("ignores expired, malformed and secret-shaped handoffs", async () => {
    saveAnonymousState("interviewDraft", draft, {
      now: Date.now() - ANONYMOUS_STATE_TTL_MS - 1000,
    });
    const first = renderPractice({ landingDraft: true });
    await waitReady();
    expect(screen.queryByDisplayValue(message)).toBeNull();
    first.unmount();
    expect(
      saveAnonymousState("interviewDraft", {
        ...draft,
        answer: "key sk-abcdefghijklmnopqrstuvwxyz",
      }),
    ).toBe(false);
    saveAnonymousState("interviewDraft", { ...draft, mode: "unknown" });
    renderPractice();
    await waitReady();
    expect(screen.queryByRole("button", { name: "handoff.use" })).toBeNull();
    expect(readAnonymousHandoff("interviewDraft")).toBeNull();
  });
});

/**
 * Prompt 61 P2.3: a catalog question validated by the practice page. Before
 * prompt 61 the component took no question, so "Practice this" could not
 * preselect one and sessions never recorded it for repeat avoidance.
 */
describe("preselected catalog question", () => {
  const question = {
    id: "61000000-0000-4000-8000-000000000061",
    slug: "two-sum",
    title: "Synthetic two sum",
    mode: "behavioral" as const,
  };

  it("preselects its mode, records it on create, and opens with it", async () => {
    mocks.create.mockResolvedValue({ session: { id: sessionId } });
    renderPractice({ question, initialMode: "genai" });
    await waitReady();
    expect(
      screen.getByRole("radio", { name: "modes.behavioral" }),
    ).toBeChecked();
    const title = screen.getByText("Synthetic two sum");
    expect(title).toHaveAttribute("lang", "en");
    expect(title.closest("[data-practice-question]")).toHaveTextContent(
      "selectedQuestion",
    );
    toConnect();
    toReview();
    fireEvent.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(mocks.create.mock.calls[0]?.[0]).toMatchObject({
      mode: "behavioral",
      questionId: question.id,
    });
    await waitFor(() =>
      expect(sessionStorage.getItem("prepkit.practice.member-35")).toContain(
        "openingQuestion:Synthetic two sum",
      ),
    );
  });

  it("explains and drops the question when the member picks another mode", async () => {
    mocks.create.mockResolvedValue({ session: { id: sessionId } });
    renderPractice({ question, role: "" });
    await waitReady();
    fireEvent.click(screen.getByRole("radio", { name: "modes.technical" }));
    expect(
      screen.getByText("selectedQuestionMismatch:modes.behavioral"),
    ).toBeVisible();
    // P2.2: the incompatible question is cleared, so step 1 needs a choice.
    expect(
      screen.getByRole("button", { name: "setupFlow.next.question" }),
    ).toBeDisabled();
    fireEvent.click(
      screen.getByRole("radio", { name: "setupFlow.source.interviewer" }),
    );
    toConnect();
    toReview();
    fireEvent.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(mocks.create.mock.calls[0]?.[0]).toMatchObject({
      mode: "technical",
    });
    expect(mocks.create.mock.calls[0]?.[0]).not.toHaveProperty("questionId");
    await waitFor(() =>
      expect(sessionStorage.getItem("prepkit.practice.member-35")).toContain(
        "generalRole",
      ),
    );
  });
});

/**
 * Prompt 61 P2.2: Choose question -> Interview settings -> Connect key. Before
 * this prompt the setup was one long form with Start at the bottom, so none of
 * these step, summary, focus or preservation contracts existed.
 */
describe("four-step practice setup (prompt 61 P2.2)", () => {
  const setupKey = "prepkit.practiceSetup.v1.member-35";
  const catalogQuestion = (
    id: string,
    title: string,
    mode: string,
  ): Record<string, unknown> => ({
    id,
    slug: title.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    title,
    topicId: "arrays",
    patternId: "two-pointers",
    difficulty: "medium",
    mode,
    externalUrl: "https://example.invalid/q",
    license: "mit",
    sourceRepo: "synthetic/questions",
    sourceCommit: "a".repeat(40),
    lastSynced: "2026-10-01T00:00:00.000Z",
    attribution: {
      party: "Synthetic Author",
      sourceUrl: "https://example.invalid/q",
    },
    listMemberships: [],
    companies: [],
  });
  const primaryCount = () =>
    document.querySelectorAll("[data-practice-primary]").length;

  it("uses an ordered stepper with aria-current, visible state text, one primary action per step and focus on each step heading", async () => {
    renderPractice();
    await waitReady();
    const stepper = screen.getByRole("list", { name: "setupFlow.stepsLabel" });
    const items = within(stepper).getAllByRole("listitem");
    expect(stepper.tagName).toBe("OL");
    expect(items).toHaveLength(4);
    expect(items[0]).toHaveAttribute("aria-current", "step");
    expect(items[0]).toHaveTextContent("setupFlow.status.current");
    expect(items[1]).not.toHaveAttribute("aria-current");
    expect(items[1]).toHaveTextContent("setupFlow.status.upcoming");
    const first = screen.getByRole("heading", {
      level: 3,
      name: "setupFlow.steps.question",
    });
    // No focus jump on first render.
    expect(first).not.toHaveFocus();
    expect(primaryCount()).toBe(1);
    expect(
      screen.queryByRole("button", { name: "setupFlow.back" }),
    ).not.toBeInTheDocument();
    // All four modes stay selectable.
    expect(
      within(screen.getByRole("radiogroup", { name: "mode" }))
        .getAllByRole("radio")
        .map((option) => option.getAttribute("value")),
    ).toEqual(["technical", "behavioral", "system_design", "genai"]);

    toSettings();
    expect(
      screen.getByRole("heading", {
        level: 3,
        name: "setupFlow.steps.settings",
      }),
    ).toHaveFocus();
    expect(items[0]).toHaveTextContent("setupFlow.status.done");
    expect(items[1]).toHaveAttribute("aria-current", "step");
    expect(primaryCount()).toBe(1);

    fireEvent.click(
      screen.getByRole("button", { name: "setupFlow.next.settings" }),
    );
    expect(
      screen.getByRole("heading", {
        level: 3,
        name: "setupFlow.steps.connect",
      }),
    ).toHaveFocus();
    expect(items[2]).toHaveAttribute("aria-current", "step");
    expect(primaryCount()).toBe(1);
    expect(
      screen.getByRole("button", { name: "wizard.nextReview" }),
    ).toHaveAttribute("data-practice-primary");
    toReview();
    expect(items[3]).toHaveAttribute("aria-current", "step");
    expect(
      screen.getByRole("heading", { level: 3, name: "setupFlow.steps.review" }),
    ).toHaveFocus();
    expect(primaryCount()).toBe(1);
    expect(screen.getByRole("button", { name: "start" })).toHaveAttribute(
      "data-practice-primary",
    );
    fireEvent.click(screen.getByRole("button", { name: "setupFlow.back" }));
    expect(
      screen.getByRole("heading", {
        level: 3,
        name: "setupFlow.steps.connect",
      }),
    ).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "setupFlow.back" }));
    expect(
      screen.getByRole("heading", {
        level: 3,
        name: "setupFlow.steps.settings",
      }),
    ).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "setupFlow.back" }));
    expect(
      screen.getByRole("heading", {
        level: 3,
        name: "setupFlow.steps.question",
      }),
    ).toHaveFocus();
  });

  it("keeps question, mode, answer, settings and model across back, forward and refresh", async () => {
    mocks.models = ["recorded/text", "recorded/second"];
    sessionStorage.setItem(
      "prepkit.practice.member-35",
      JSON.stringify({
        sessionId: null,
        draft: "My unsent work",
        attempt: null,
      }),
    );
    const view = renderPractice({ role: "" });
    await waitReady();
    fireEvent.click(screen.getByRole("radio", { name: "modes.system_design" }));
    fireEvent.click(
      screen.getByRole("radio", { name: "personas.challenging" }),
    );
    toSettings();
    fireEvent.change(screen.getByLabelText("language"), {
      target: { value: "fr" },
    });
    fireEvent.change(screen.getByLabelText("role"), {
      target: { value: "Staff engineer" },
    });
    toConnect();
    const combobox = screen.getByRole("combobox", { name: "model" });
    fireEvent.change(combobox, { target: { value: "second" } });
    fireEvent.click(screen.getByRole("option", { name: /recorded\/second/ }));
    toReview();
    // The review summarizes all choices before any provider request.
    const summary = screen.getByRole("region", {
      name: "setupFlow.summaryTitle",
    });
    for (const text of [
      "modes.system_design",
      "setupFlow.interviewerAsks",
      "personas.challenging",
      "Français",
      "Synthetic Company",
      "Staff engineer",
      "Label recorded/second",
    ])
      expect(summary).toHaveTextContent(text);
    expect(screen.getByDisplayValue("My unsent work")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "setupFlow.back" }));
    expect(screen.getByRole("combobox", { name: "model" })).toHaveValue(
      "Label recorded/second",
    );
    fireEvent.click(screen.getByRole("button", { name: "setupFlow.back" }));
    expect(screen.getByLabelText("language")).toHaveValue("fr");
    expect(screen.getByLabelText("role")).toHaveValue("Staff engineer");
    fireEvent.click(screen.getByRole("button", { name: "setupFlow.back" }));
    expect(
      screen.getByRole("radio", { name: "personas.challenging" }),
    ).toBeChecked();
    expect(
      screen.getByRole("radio", { name: "modes.system_design" }),
    ).toBeChecked();
    expect(screen.getByDisplayValue("My unsent work")).toBeVisible();

    // Refresh (or a sign-in round trip in this tab) restores the same step.
    toConnect();
    view.unmount();
    renderPractice({ role: "" });
    await waitReady();
    expect(
      screen.getByRole("heading", {
        level: 3,
        name: "setupFlow.steps.connect",
      }),
    ).not.toHaveFocus();
    expect(
      screen.queryByRole("region", { name: "setupFlow.summaryTitle" }),
    ).toBeNull();
    expect(screen.getByRole("combobox", { name: "model" })).toHaveValue(
      "Label recorded/second",
    );
    expect(screen.getByDisplayValue("My unsent work")).toBeVisible();
    const stored = sessionStorage.getItem(setupKey) ?? "";
    expect(stored).toContain("system_design");
    expect(localStorage.getItem(setupKey)).toBeNull();
    toReview();
    fireEvent.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(mocks.create.mock.calls[0]?.[0]).toMatchObject({
      mode: "system_design",
      persona: "challenging",
      language: "fr",
      companyId: "company-id",
      model: "recorded/second",
    });
  });

  it("restores setup when the same practice link returns from sign-in, but starts fresh for a new intent", async () => {
    const question = {
      id: "61000000-0000-4000-8000-000000000061",
      slug: "two-sum",
      title: "Synthetic two sum",
      mode: "behavioral" as const,
    };
    const first = renderPractice({ question });
    await waitReady();
    toConnect();
    first.unmount();
    const back = renderPractice({ question });
    await waitReady();
    expect(
      screen.getByRole("heading", {
        level: 3,
        name: "setupFlow.steps.connect",
      }),
    ).toBeVisible();
    toReview();
    expect(
      screen.getByRole("region", { name: "setupFlow.summaryTitle" }),
    ).toHaveTextContent("Synthetic two sum");
    back.unmount();
    renderPractice({ initialMode: "genai" });
    await waitReady();
    expect(
      screen.getByRole("heading", {
        level: 3,
        name: "setupFlow.steps.question",
      }),
    ).toBeVisible();
    expect(screen.getByRole("radio", { name: "modes.genai" })).toBeChecked();
  });

  it("treats a restored landing draft as the chosen question", async () => {
    const draft = {
      mode: "behavioral",
      questionId: "landing:behavioral",
      question: "Tell me about a disagreement.",
      answer: "We wrote down both options and used data to decide.",
    };
    saveAnonymousState("interviewDraft", draft);
    renderPractice({ landingDraft: true });
    await waitReady();
    await screen.findByDisplayValue(
      `landingDraft:${draft.question}/${draft.answer}`,
    );
    expect(
      screen.getByRole("radio", { name: "setupFlow.source.landing" }),
    ).toBeChecked();
    const next = screen.getByRole("button", {
      name: "setupFlow.next.question",
    });
    expect(next).toBeEnabled();
    expect(next).not.toHaveAttribute("aria-describedby");
    toReview();
    expect(
      screen.getByRole("region", { name: "setupFlow.summaryTitle" }),
    ).toHaveTextContent(draft.question);

    toReview();
    fireEvent.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(mocks.create.mock.calls[0]?.[0]).toMatchObject({
      mode: "behavioral",
    });
    expect(mocks.create.mock.calls[0]?.[0]).not.toHaveProperty("questionId");
    clearAnonymousState();
  });

  it("moves off an incompatible landing question with a notice and restores its mode when chosen again", async () => {
    const draft = {
      mode: "behavioral",
      questionId: "landing:behavioral",
      question: "Tell me about a disagreement.",
      answer: "We wrote down both options and used data to decide.",
    };
    saveAnonymousState("interviewDraft", draft);
    renderPractice({ landingDraft: true });
    await waitReady();
    const message = `landingDraft:${draft.question}/${draft.answer}`;
    await screen.findByDisplayValue(message);
    fireEvent.click(screen.getByRole("radio", { name: "modes.genai" }));
    expect(
      screen.getByText("selectedQuestionMismatch:modes.behavioral"),
    ).toBeVisible();
    expect(
      screen.getByRole("radio", { name: "setupFlow.source.interviewer" }),
    ).toBeChecked();
    // The member's text is never removed by a mode change.
    expect(screen.getByDisplayValue(message)).toBeVisible();
    fireEvent.click(
      screen.getByRole("radio", { name: "setupFlow.source.landing" }),
    );
    expect(
      screen.getByRole("radio", { name: "modes.behavioral" }),
    ).toBeChecked();
    expect(
      screen.queryByText("selectedQuestionMismatch:modes.behavioral"),
    ).toBeNull();
    clearAnonymousState();
  });

  it("shows the preselected catalog question in the question step", async () => {
    const question = {
      id: "61000000-0000-4000-8000-000000000061",
      slug: "two-sum",
      title: "Synthetic two sum",
      mode: "technical" as const,
    };
    const { container } = renderPractice({ question });
    await waitReady();
    const step = container.querySelector('[data-practice-step="question"]');
    // Not in the loaded page: named once by the line above the list.
    expect(step?.querySelectorAll("[data-practice-question]")).toHaveLength(1);
    expect(step?.querySelector("[data-practice-question]")).toHaveTextContent(
      "Synthetic two sum",
    );
    expect(
      screen.getByRole("radio", { name: "setupFlow.source.catalog" }),
    ).toBeChecked();
    expect(
      screen.getByRole("button", { name: "setupFlow.next.question" }),
    ).toBeEnabled();
    toReview();
    expect(
      within(
        screen.getByRole("region", { name: "setupFlow.summaryTitle" }),
      ).getByText("Synthetic two sum"),
    ).toHaveAttribute("lang", "en");
  });

  it("clears an incompatible catalog question with a notice when the mode changes", async () => {
    const question = {
      id: "61000000-0000-4000-8000-000000000061",
      slug: "two-sum",
      title: "Synthetic two sum",
      mode: "behavioral" as const,
    };
    const { container } = renderPractice({ question });
    await waitReady();
    fireEvent.click(screen.getByRole("radio", { name: "modes.technical" }));
    expect(
      screen.getByText("selectedQuestionMismatch:modes.behavioral"),
    ).toBeVisible();
    expect(container.querySelector("[data-practice-question]")).toBeNull();
    const next = screen.getByRole("button", {
      name: "setupFlow.next.question",
    });
    expect(next).toBeDisabled();
    expect(next).toHaveAccessibleDescription("setupFlow.blocked.question");
    // Switching back does not resurrect a question silently.
    fireEvent.click(screen.getByRole("radio", { name: "modes.behavioral" }));
    expect(container.querySelector("[data-practice-question]")).toBeNull();
    expect(next).toBeDisabled();
  });

  it("picks a catalog question from the mode-filtered list or at random", async () => {
    mocks.catalog = [
      catalogQuestion(
        "61000000-0000-4000-8000-000000000001",
        "Synthetic intervals",
        "technical",
      ),
      catalogQuestion(
        "61000000-0000-4000-8000-000000000002",
        "Synthetic conflict story",
        "behavioral",
      ),
      catalogQuestion(
        "61000000-0000-4000-8000-000000000003",
        "Synthetic graph walk",
        "technical",
      ),
    ];
    const { container } = renderPractice({ role: "" });
    await waitReady();
    fireEvent.click(
      screen.getByRole("radio", { name: "setupFlow.source.catalog" }),
    );
    const next = screen.getByRole("button", {
      name: "setupFlow.next.question",
    });
    expect(next).toHaveAccessibleDescription("setupFlow.blocked.question");
    const list = screen.getByRole("radiogroup", {
      name: "setupFlow.picker.label:modes.technical",
    });
    expect(within(list).getAllByRole("radio")).toHaveLength(2);
    expect(within(list).queryByText("Synthetic conflict story")).toBeNull();
    expect(list).toHaveTextContent("Synthetic Author");
    fireEvent.click(
      within(list).getByRole("radio", { name: /Synthetic intervals/ }),
    );
    expect(next).toBeEnabled();
    // P1-16: the choice is the checked radio; no second line repeats it.
    expect(
      within(list).getByRole("radio", { name: /Synthetic intervals/ }),
    ).toBeChecked();
    expect(container.querySelector("[data-practice-question]")).toBeNull();

    mocks.randomQuestion.mockResolvedValueOnce({ kind: "exhausted", total: 2 });
    fireEvent.click(
      screen.getByRole("button", { name: "setupFlow.picker.random" }),
    );
    expect(await screen.findByText("setupFlow.picker.exhausted")).toBeVisible();
    expect(mocks.randomQuestion).toHaveBeenLastCalledWith({
      mode: "technical",
    });
    mocks.randomQuestion.mockResolvedValueOnce({
      kind: "question",
      question: mocks.catalog[2],
    });
    fireEvent.click(
      screen.getByRole("button", { name: "setupFlow.picker.random" }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("radio", { name: /Synthetic graph walk/ }),
      ).toBeChecked(),
    );
    // P1-5: the pick is focused in the list. Focus moves in an effect after
    // the choice is checked, so wait for it.
    await waitFor(() =>
      expect(
        screen.getByRole("radio", { name: /Synthetic graph walk/ }),
      ).toHaveFocus(),
    );
    toConnect();
    toReview();
    fireEvent.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(mocks.create.mock.calls[0]?.[0]).toMatchObject({
      mode: "technical",
      questionId: "61000000-0000-4000-8000-000000000003",
    });
  });

  it("retries a failed start after back and forward with the same request id", async () => {
    mocks.create.mockRejectedValueOnce(new Error("network"));
    renderPractice();
    await waitReady();
    toConnect();
    toReview();
    fireEvent.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("errors.retry"),
    );
    fireEvent.click(screen.getByRole("button", { name: "setupFlow.back" }));
    fireEvent.click(screen.getByRole("button", { name: "wizard.nextReview" }));
    await startSession();
    expect(mocks.create).toHaveBeenCalledTimes(2);
    expect(mocks.create.mock.calls[1]?.[0].requestId).toBe(
      mocks.create.mock.calls[0]?.[0].requestId,
    );
    expect(mocks.prepare).not.toHaveBeenCalled();
    expect(mocks.complete).not.toHaveBeenCalled();
  });
});

/** Prompt 61 P2.10: before this prompt disabled actions had no explanation. */
describe("disabled primary actions explain why (prompt 61 P2.10)", () => {
  async function connectStep() {
    renderPractice();
    await waitReady();
    toConnect();
    return screen.getByRole("button", { name: "wizard.nextReview" });
  }

  it.each([
    [
      "catalogLoading",
      () => {
        mocks.models = undefined;
      },
    ],
    [
      "catalogError",
      () => {
        mocks.models = undefined;
        mocks.modelsError = true;
      },
    ],
    [
      "model",
      () => {
        mocks.models = [];
      },
    ],
  ])("explains a blocked model step (%s)", async (reason, arrange) => {
    arrange();
    renderPractice();
    await waitReady();
    toConnect();
    const next = screen.getByRole("button", {
      name: "wizard.nextReview",
    });
    expect(next).toBeDisabled();
    expect(next).toHaveAccessibleDescription(`setupFlow.blocked.${reason}`);
    expect(screen.getByText(`setupFlow.blocked.${reason}`)).toBeVisible();
  });

  it.each([
    [
      "key",
      () => {
        mocks.connectionEnabled = false;
      },
    ],
    [
      "offline",
      () => {
        mocks.online = false;
      },
    ],
  ])("explains a blocked review transition (%s)", async (reason, arrange) => {
    arrange();
    const start = await connectStep();
    if (reason === "key") {
      // Prompt 70 P2-4: a missing key keeps Next enabled; pressing it stays
      // on the key step instead of moving to review.
      expect(start).toBeEnabled();
      fireEvent.click(start);
      expect(
        screen.getByRole("button", { name: "wizard.nextReview" }),
      ).toBeVisible();
      return;
    }
    expect(start).toBeDisabled();
    expect(start).toHaveAccessibleDescription(`setupFlow.blocked.${reason}`);
  });

  it("explains a key that failed its test until the key changes", async () => {
    const start = await connectStep();
    expect(start).toBeEnabled();
    // Prompt 70 P2-4: a failed key keeps Next enabled; pressing it returns
    // to the key field (whose test outcome explains why) and stays here.
    act(() => mocks.keyOnOutcome?.("invalidKey"));
    expect(start).toBeEnabled();
    fireEvent.click(start);
    expect(
      screen.getByRole("button", { name: "wizard.nextReview" }),
    ).toBeVisible();
    act(() => mocks.keyOnOutcome?.("rateLimited"));
    expect(start).toBeEnabled();
    act(() => mocks.keyOnOutcome?.(null));
    expect(start).toBeEnabled();
  });

  it("explains Start while the session is being created", async () => {
    let resolveCreate: ((value: unknown) => void) | undefined;
    mocks.create.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );
    await connectStep();
    toReview();
    const start = screen.getByRole("button", { name: "start" });
    fireEvent.click(start);
    await waitFor(() => expect(start).toBeDisabled());
    expect(start).toHaveAccessibleDescription("setupFlow.blocked.busy");
    await act(async () => resolveCreate?.({ session: { id: sessionId } }));
  });

  it("explains disabled Send and Finish in a session", async () => {
    renderPractice();
    await waitReady();
    await startSession();
    fireEvent.change(screen.getByLabelText("answer"), {
      target: { value: "" },
    });
    const send = screen.getByRole("button", { name: "send" });
    const finish = screen.getByRole("button", { name: "finish" });
    expect(send).toHaveAccessibleDescription("setupFlow.blocked.answer");
    expect(finish).toHaveAccessibleDescription("setupFlow.blocked.noTurns");
    fireEvent.change(screen.getByLabelText("answer"), {
      target: { value: "Answer" },
    });
    expect(send).toBeEnabled();
    expect(send).not.toHaveAttribute("aria-describedby");
    act(() => mocks.keyOnConnection?.(null));
    expect(send).toHaveAccessibleDescription("setupFlow.blocked.key");
    expect(finish).toHaveAccessibleDescription("setupFlow.blocked.key");
  });

  it("explains Send while a reply streams and Finish while a response is unsaved", async () => {
    let finishTurn: ((value: string) => void) | undefined;
    mocks.turn.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          finishTurn = resolve;
        }),
    );
    renderPractice();
    await waitReady();
    await startSession();
    fireEvent.change(screen.getByLabelText("answer"), {
      target: { value: "Answer" },
    });
    fireEvent.click(screen.getByRole("button", { name: "send" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "send" })).toBeDisabled(),
    );
    expect(
      screen.getByRole("button", { name: "send" }),
    ).toHaveAccessibleDescription("setupFlow.blocked.busy");
    await act(async () => finishTurn?.("Question?"));
    await waitFor(() => expect(mocks.complete).toHaveBeenCalled());
  });

  it("explains Finish when a saved response still needs its acknowledgement", async () => {
    mocks.searchSession = sessionId;
    mocks.session = active({
      transcript: [{ id: "user", role: "user", content: "Evidence" }],
    });
    sessionStorage.setItem(
      "prepkit.practice.member-35",
      JSON.stringify({
        sessionId,
        draft: "Answer",
        attempt: { requestId, draft: "Answer", response: "Saved question?" },
      }),
    );
    renderPractice();
    const finish = await screen.findByRole("button", { name: "finish" });
    await waitFor(() =>
      expect(finish).toHaveAccessibleDescription("setupFlow.blocked.unsaved"),
    );
  });

  it("explains offline Send for a resumed session", async () => {
    mocks.online = false;
    mocks.searchSession = sessionId;
    sessionStorage.setItem(
      "prepkit.practice.member-35",
      JSON.stringify({ sessionId, draft: "Answer", attempt: null }),
    );
    renderPractice();
    const send = await screen.findByRole("button", { name: "send" });
    expect(send).toBeDisabled();
    expect(send).toHaveAccessibleDescription("setupFlow.blocked.offline");
  });
});

/** The real credential leaf, driven through every setup step. */
describe("provider key stays in memory across steps (prompt 61 P2.2)", () => {
  const providerKeyValue = `sk-or-v1-${"k".repeat(48)}`;
  function everywhere() {
    return JSON.stringify({
      session: Object.entries(sessionStorage),
      local: Object.entries(localStorage),
      href: location.href,
    });
  }

  it("never writes the key to storage or the URL and keeps it while moving between steps", async () => {
    mocks.realKeyEntry = true;
    const view = renderPractice();
    await waitReady();
    toConnect();
    const start = screen.getByRole("button", { name: "wizard.nextReview" });
    // Prompt 70 P2-4: Next with no key focuses the field and shows its error
    // under it, linked by aria-describedby; nothing is stored.
    fireEvent.click(start);
    const field = screen.getByLabelText("keyLabel", { selector: "input" });
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription(/^shape\.empty/);
    fireEvent.change(screen.getByLabelText("keyLabel", { selector: "input" }), {
      target: { value: providerKeyValue },
    });
    expect(start).toBeEnabled();
    expect(everywhere()).not.toContain(providerKeyValue);
    fireEvent.click(screen.getByRole("button", { name: "setupFlow.back" }));
    expect(everywhere()).not.toContain(providerKeyValue);
    fireEvent.click(screen.getByRole("button", { name: "setupFlow.back" }));
    expect(everywhere()).not.toContain(providerKeyValue);
    toConnect();
    // Still connected: the credential leaf stayed mounted in memory.
    expect(
      screen.getByRole("button", { name: "wizard.nextReview" }),
    ).toBeEnabled();
    toReview();
    fireEvent.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(JSON.stringify(mocks.create.mock.calls)).not.toContain(
      providerKeyValue,
    );
    await waitFor(() => expect(screen.getByLabelText("answer")).toBeVisible());
    expect(everywhere()).not.toContain(providerKeyValue);
    expect(document.body.innerHTML).not.toContain(providerKeyValue);
    // A refresh forgets the key; the member enters it again.
    view.unmount();
    mocks.searchSession = null;
    sessionStorage.removeItem("prepkit.practice.member-35");
    renderPractice();
    await waitReady();
    expect(everywhere()).not.toContain(providerKeyValue);
    toConnect();
    const again = screen.getByLabelText("keyLabel", { selector: "input" });
    expect(again).toHaveValue("");
    expect(again).toHaveAttribute("aria-invalid", "false");
  });
});

describe("practice wizard (prompt 62 Phase 4)", () => {
  const providerKeyValue = `sk-or-v1-${"q".repeat(48)}`;
  function everywhere() {
    return JSON.stringify({
      session: Object.entries(sessionStorage),
      local: Object.entries(localStorage),
      href: location.href,
      search: location.search,
      hash: location.hash,
    });
  }
  function keyField() {
    return screen.getByLabelText("keyLabel", { selector: "input" });
  }

  it("restores non-secret selections on return to the plain page, never the key (P1-7)", async () => {
    mocks.realKeyEntry = true;
    const first = renderPractice();
    await waitReady();
    fireEvent.click(screen.getByRole("radio", { name: "modes.behavioral" }));
    toSettings();
    fireEvent.change(screen.getByLabelText("role"), {
      target: { value: "Staff engineer" },
    });
    toConnect();
    fireEvent.change(keyField(), { target: { value: providerKeyValue } });
    expect(everywhere()).not.toContain(providerKeyValue);
    const stored = sessionStorage.getItem("prepkit.practiceSetup.v1.member-35");
    expect(stored).toContain('"step":"connect"');
    expect(stored).toContain('"companyId":"company-id"');
    expect(stored).not.toContain(providerKeyValue);
    first.unmount();
    // Return through the nav: no intent in the URL.
    renderPractice({ company: "", role: "" });
    await waitReady();
    expect(
      screen.getByRole("heading", {
        level: 3,
        name: "setupFlow.steps.connect",
      }),
    ).toBeVisible();
    // The key was memory-only: it is gone and asked for again.
    expect(keyField()).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "setupFlow.back" }));
    expect(screen.getByLabelText("role")).toHaveValue("Staff engineer");
    expect(screen.getByRole("combobox", { name: "company" })).toHaveValue(
      "Synthetic Company",
    );
    fireEvent.click(screen.getByRole("button", { name: "setupFlow.back" }));
    expect(
      screen.getByRole("radio", { name: "modes.behavioral" }),
    ).toBeChecked();
    expect(everywhere()).not.toContain(providerKeyValue);
    expect(everywhere()).not.toContain(providerKeyValue.slice(9));
  });

  it("merges the practice notice into the SF.12 notice area and remembers its dismissal (P1-10)", async () => {
    const links = [{ href: "/en/legal/byok", label: "BYOK terms" }];
    const view = renderPractice({ noticeLinks: links });
    await waitReady();
    const area = screen.getByRole("region", { name: "label" });
    const notice = area.querySelector('[data-notice-id="practice-notice"]');
    expect(notice).toHaveTextContent("wizard.notice");
    expect(
      within(notice as HTMLElement).getByRole("link", { name: "BYOK terms" }),
    ).toHaveAttribute("href", "/en/legal/byok");
    // No company policy panel above the wizard during setup (P1-9).
    expect(
      area.querySelector('[data-notice-id="practice-company-policy"]'),
    ).toBeNull();
    fireEvent.click(
      within(area).getByRole("button", { name: "dismiss:wizard.notice" }),
    );
    expect(
      localStorage.getItem("prepkit.notice.dismissed.practice-notice"),
    ).toBe("1");
    expect(screen.queryByRole("region", { name: "label" })).toBeNull();
    view.unmount();
    renderPractice({ noticeLinks: links });
    await waitReady();
    // Remembered from the first render: nothing flashes in.
    expect(screen.queryByText("wizard.notice")).toBeNull();
  });

  it("shows the draft banner open and folds the practice notice behind one toggle (P1-10)", async () => {
    saveAnonymousState("interviewDraft", {
      mode: "technical",
      questionId: "landing:technical",
      question: "Design a rate limiter.",
      answer: "A token bucket per key.",
    });
    renderPractice();
    await waitReady();
    const area = screen.getByRole("region", { name: "label" });
    const toggle = within(area).getByRole("button", { name: "showMore:1" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(
      area.querySelector('[data-notice-id="practice-landing-draft"]'),
    ).toHaveTextContent("handoff.offer");
    expect(screen.getByText("wizard.notice")).not.toBeVisible();
    clearAnonymousState();
  });

  it("moves the company policy into the notice area during a session", async () => {
    mocks.searchSession = sessionId;
    renderPractice();
    await waitFor(() => expect(screen.getByLabelText("answer")).toBeVisible());
    const policy = document.querySelector(
      '[data-notice-id="practice-company-policy"]',
    );
    expect(policy).toHaveTextContent("allowsAI.unknown");
    expect(policy).toHaveTextContent("recruiterNotice");
    // The session notice names whose policy it is.
    expect(policy).toHaveTextContent("\u2068Synthetic Company\u2069: policy");
    // Required: never dismissible.
    expect(
      within(policy as HTMLElement).queryByRole("button", { name: /dismiss/ }),
    ).toBeNull();
  });

  it("puts the key link beside the field with a placeholder and guidance, and explains disabled Test and Clear (P1-12, P1-13)", async () => {
    mocks.realKeyEntry = true;
    renderPractice();
    await waitReady();
    toConnect();
    const field = keyField();
    expect(field).toHaveAttribute("placeholder", "placeholder");
    expect(field).toHaveAttribute("type", "password");
    expect(field).toHaveAccessibleDescription(/^guidance keyHelp/);
    const link = screen.getByRole("link", { name: /getKey/ });
    expect(link).toHaveAttribute("href", "https://openrouter.ai/keys");
    expect(link).toHaveAttribute("target", "_blank");
    // Next to the field: in the same label row.
    expect(link.parentElement).toBe(
      screen.getByText("keyLabel", { selector: "label" }).parentElement,
    );
    // The BYOK explanation stays on the step.
    expect(screen.getByText("charges")).toBeVisible();
    expect(screen.getByText("trust")).toBeVisible();
    const test = screen.getByRole("button", { name: "test" });
    const clear = screen.getByRole("button", { name: "clearKey" });
    expect(test).toBeDisabled();
    expect(clear).toBeDisabled();
    // Prompt 70 P2-4: one reason line under the Test/Clear row covers both.
    expect(screen.getByText("reasons.noKey")).toBeVisible();
    expect(screen.queryByText("reasons.noKeyToClear")).toBeNull();
    expect(test).toHaveAccessibleDescription(/reasons\.noKey/);
    expect(clear).toHaveAccessibleDescription("reasons.noKey");
    fireEvent.change(field, { target: { value: "short" } });
    expect(screen.getByText("reasons.invalidKey")).toBeVisible();
    expect(clear).toBeEnabled();
    expect(screen.queryByText("reasons.noKeyToClear")).toBeNull();
    fireEvent.change(field, { target: { value: providerKeyValue } });
    expect(test).toBeEnabled();
    expect(screen.queryByText(/^reasons\./)).toBeNull();
    fireEvent.click(clear);
    expect(field).toHaveValue("");
    expect(screen.getByText("reasons.noKey")).toBeVisible();
    expect(everywhere()).not.toContain(providerKeyValue);
  });
});

describe("keep the key for this tab (opt-in)", () => {
  const providerKeyValue = `sk-or-v1-${"k".repeat(48)}`;

  it("survives a refresh only when ticked and returns to review", async () => {
    mocks.realKeyEntry = true;
    const first = renderPractice({ company: "", role: "" });
    await waitReady();
    toConnect();
    fireEvent.click(screen.getByRole("checkbox", { name: "keep.label" }));
    fireEvent.change(screen.getByLabelText("keyLabel", { selector: "input" }), {
      target: { value: providerKeyValue },
    });
    // The model list loads lazily; review opens once a model is selected.
    await waitFor(() => {
      toReview();
      expect(
        screen.getByRole("heading", {
          level: 3,
          name: "setupFlow.steps.review",
        }),
      ).toBeVisible();
    });
    expect(sessionStorage.getItem("prepkit.byok.tab")).toContain(
      providerKeyValue,
    );
    // Saved setup and practice work stay key-free.
    expect(
      sessionStorage.getItem("prepkit.practiceSetup.v1.member-35"),
    ).not.toContain(providerKeyValue);
    expect(localStorage).toHaveLength(0);
    first.unmount();

    renderPractice({ company: "", role: "" });
    await waitReady();
    expect(
      screen.getByRole("heading", { level: 3, name: "setupFlow.steps.review" }),
    ).toBeVisible();
    expect(
      screen.getByLabelText("keyLabel", { selector: "input" }),
    ).toHaveValue(providerKeyValue);
  });

  it("still asks again after a refresh when not ticked", async () => {
    mocks.realKeyEntry = true;
    const first = renderPractice({ company: "", role: "" });
    await waitReady();
    toConnect();
    fireEvent.change(screen.getByLabelText("keyLabel", { selector: "input" }), {
      target: { value: providerKeyValue },
    });
    await waitFor(() => {
      toReview();
      expect(
        screen.getByRole("heading", {
          level: 3,
          name: "setupFlow.steps.review",
        }),
      ).toBeVisible();
    });
    first.unmount();
    renderPractice({ company: "", role: "" });
    await waitReady();
    expect(
      screen.getByRole("heading", {
        level: 3,
        name: "setupFlow.steps.connect",
      }),
    ).toBeVisible();
    expect(
      screen.getByLabelText("keyLabel", { selector: "input" }),
    ).toHaveValue("");
    expect(sessionStorage.getItem("prepkit.byok.tab")).toBeNull();
  });
});

describe("client message subset of /member/interviews (prompt 70 P0-3)", () => {
  const en = JSON.parse(readFileSync("messages/en.json", "utf8"));
  const combos = [false, true].flatMap((targetedPrep) =>
    [false, true].flatMap((aiRounds) =>
      [false, true].map((weaknessLoop) => ({
        targetedPrep,
        aiRounds,
        weaknessLoop,
      })),
    ),
  );

  it.each(combos)(
    "resolves every lookup with targetedPrep=$targetedPrep aiRounds=$aiRounds weaknessLoop=$weaknessLoop",
    async (features) => {
      mocks.subset = practiceClientMessages(en, features);
      const props = {
        jobs: features.targetedPrep,
        rounds: features.aiRounds,
        drills: features.weaknessLoop,
      };
      // The setup wizard, with the job and round sources when switched on.
      const setup = renderPractice(props);
      await waitReady();
      expect(
        document.querySelector('[data-practice-source="job"]') !== null,
      ).toBe(features.targetedPrep);
      setup.unmount();
      // A running session that belongs to a job.
      mocks.searchSession = sessionId;
      mocks.session = active({
        session: {
          ...active().session,
          jobId: "33333333-3333-4333-8333-333333333333",
        },
      });
      renderPractice(props);
      await waitReady();
      await waitFor(() =>
        expect(
          document.querySelector("[data-practice-job-link]") !== null,
        ).toBe(features.targetedPrep),
      );
      expect(mocks.misses).toEqual([]);
    },
  );
});
