import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

async function load() {
  vi.resetModules();
  return import("./interview-providers");
}

function streamed(value: unknown, status = 200) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    }),
    { status },
  );
}

afterEach(() => vi.restoreAllMocks());

describe("interview provider catalog", () => {
  it("loads, filters, sorts, de-duplicates and caches the fixed TLS catalog", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      streamed({
        data: [
          {
            id: "z/text",
            architecture: {
              input_modalities: ["text"],
              output_modalities: ["text"],
            },
          },
          {
            id: "a/text",
            architecture: {
              input_modalities: ["text"],
              output_modalities: ["text"],
            },
          },
          {
            id: "a/text",
            architecture: {
              input_modalities: ["text"],
              output_modalities: ["text"],
            },
          },
          {
            id: "v/image",
            architecture: {
              input_modalities: ["image"],
              output_modalities: ["text"],
            },
          },
          {
            id: "v/multi",
            architecture: {
              input_modalities: ["text"],
              output_modalities: ["text", "image"],
            },
          },
        ],
      }),
    );
    const { interviewModels } = await load();
    const first = await interviewModels();
    first.push("mutated/local");
    expect(await interviewModels()).toEqual(["a/text", "z/text"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://openrouter.ai/api/v1/models",
      expect.objectContaining({ redirect: "error", cache: "no-store" }),
    );
  });

  // Prompt 58 regression (prompt 27 registry): the live catalog began listing
  // alias ids such as `~openai/gpt-sol-latest`. The parser validated the whole
  // list with the strict id pattern, so one alias made every model
  // unavailable and practice could not start.
  it("skips entries it cannot use instead of rejecting the whole catalog", async () => {
    const recorded = JSON.parse(
      readFileSync(
        "src/test/fixtures/openrouter/models-2026-10-01.json",
        "utf8",
      ),
    ) as { data: unknown[] };
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      streamed({
        data: [
          ...recorded.data,
          { id: "missing/architecture" },
          { id: "bad/modalities", architecture: { input_modalities: "text" } },
          { id: 42, architecture: {} },
          null,
          "not-an-object",
        ],
      }),
    );
    const { interviewModels } = await load();
    const models = await interviewModels();
    // P2.4: the `:batch` variant (Batch API pricing, not chat) is excluded.
    // Recommendations sort first by rank, then the rest by id.
    expect(models).toEqual([
      "anthropic/claude-sonnet-5.5",
      "openai/gpt-6.1-sol",
      "openai/gpt-6.1-sol-pro",
    ]);
    expect(models.some((id) => id.startsWith("~"))).toBe(false);
  });

  it("stays unavailable when no entry is usable", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      streamed({
        data: [
          {
            id: "~vendor/alias-latest",
            architecture: {
              input_modalities: ["text"],
              output_modalities: ["text"],
            },
          },
          { id: "missing/architecture" },
        ],
      }),
    );
    const { interviewModels } = await load();
    await expect(interviewModels()).rejects.toThrow(
      "interviewProviderUnavailable",
    );
  });

  it.each([
    new Response(null, { status: 503 }),
    streamed({ data: [] }),
    streamed({ nope: true }),
  ])("normalizes invalid provider responses", async (response) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(response);
    const { interviewModels } = await load();
    await expect(interviewModels()).rejects.toThrow();
  });

  it("rejects oversized and malformed streamed bodies and always cancels", async () => {
    for (const chunk of [
      new Uint8Array(8_000_001),
      new TextEncoder().encode("not json"),
    ]) {
      const cancel = vi.fn();
      vi.spyOn(globalThis, "fetch").mockResolvedValue({
        ok: true,
        body: {
          getReader: () => ({
            read: vi
              .fn()
              .mockResolvedValueOnce({ done: false, value: chunk })
              .mockResolvedValueOnce({ done: true }),
            cancel,
          }),
        },
      } as unknown as Response);
      const { interviewModels } = await load();
      await expect(interviewModels()).rejects.toThrow();
      expect(cancel).toHaveBeenCalled();
      vi.restoreAllMocks();
    }
  });
});

const recorded = JSON.parse(
  readFileSync("src/test/fixtures/openrouter/models-2026-10-03.json", "utf8"),
) as { data: unknown[] };

describe("eligible interview model catalog (P2.4)", () => {
  it("projects ids, labels, exact per-1K prices, capabilities and ranks", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(streamed(recorded));
    const { eligibleInterviewModels } = await load();
    const catalog = await eligibleInterviewModels();
    expect(catalog.stale).toBe(false);
    expect(catalog.models.map((model) => model.id)).toEqual([
      "openai/gpt-6-luna",
      "deepseek/deepseek-v4.1-flash",
      "google/gemini-3.8-flash",
      "z-ai/glm-5.3",
      "anthropic/claude-sonnet-5.5",
      "openai/gpt-6.1-sol",
      "anthropic/claude-haiku-4.5",
      "inclusionai/ling-3.1-flash",
      "openai/gpt-5.2-chat",
      "qwen/qwen3.8-27b:free",
      "synthetic/bad-price",
    ]);
    const byId = new Map(catalog.models.map((model) => [model.id, model]));
    expect(byId.get("anthropic/claude-sonnet-5.5")).toEqual({
      id: "anthropic/claude-sonnet-5.5",
      label: "Anthropic: Claude Sonnet 5.5",
      inputPricePer1k: "0.002",
      outputPricePer1k: "0.01",
      contextLength: 1000000,
      outputLimit: "max_tokens",
      recommended: true,
      rank: 5,
    });
    expect(byId.get("openai/gpt-6-luna")).toMatchObject({
      inputPricePer1k: "0.0001",
      outputPricePer1k: "0.0005",
      recommended: true,
      rank: 1,
    });
    expect(byId.get("openai/gpt-5.2-chat")).toMatchObject({
      outputLimit: "max_completion_tokens",
      inputPricePer1k: "0.00175",
      outputPricePer1k: "0.014",
      recommended: false,
    });
    expect(byId.get("openai/gpt-5.2-chat")).not.toHaveProperty("rank");
    expect(byId.get("inclusionai/ling-3.1-flash")).toMatchObject({
      inputPricePer1k: "0",
      outputPricePer1k: "0",
    });
    // A malformed price is unknown, not a reason to drop the model.
    expect(byId.get("synthetic/bad-price")).toMatchObject({
      inputPricePer1k: null,
      outputPricePer1k: null,
    });
  });

  it.each([
    ["batch variant", "anthropic/claude-sonnet-5.5:batch"],
    ["guard classifier", "meta-llama/llama-guard-4-12b"],
    ["safeguard classifier", "openai/gpt-oss-safeguard-20b"],
    ["content-safety classifier", "nvidia/nemotron-3.5-content-safety"],
    ["moderation model", "synthetic/moderation-latest"],
    ["embedding output", "synthetic/text-embedding-small"],
    ["embedding by name", "synthetic/embed-text-v1"],
    ["translation-only model", "tencent/hy-mt2-7b"],
    ["apply model", "relace/relace-apply-3"],
    ["auto router", "openrouter/auto"],
    ["free router", "openrouter/free"],
    ["third-party router", "typesafe/jev-router"],
    ["variable-price router", "nvidia/switchyard"],
    ["no output cap parameter", "sakana/fugu-max"],
    ["image output", "google/gemini-3.1-flash-lite-image"],
    ["alias id", "~anthropic/claude-sonnet-latest"],
  ])("excludes a %s (%s)", async (_kind, id) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(streamed(recorded));
    const { eligibleInterviewModels } = await load();
    const ids = (await eligibleInterviewModels()).models.map(
      (model) => model.id,
    );
    expect(
      recorded.data.some((raw) => (raw as { id?: unknown })?.id === id),
    ).toBe(true);
    expect(ids).not.toContain(id);
  });

  it("drops expired endpoints and malformed parameter lists individually", async () => {
    const { projectInterviewModels } = await load();
    const base = {
      architecture: { input_modalities: ["text"], output_modalities: ["text"] },
      supported_parameters: ["max_tokens"],
    };
    const ids = projectInterviewModels(
      {
        data: [
          { ...base, id: "vendor/retired", expiration_date: "2026-10-02" },
          { ...base, id: "vendor/retiring", expiration_date: "2026-10-31" },
          {
            ...base,
            id: "vendor/odd-params",
            supported_parameters: "max_tokens",
          },
          { ...base, id: "vendor/odd-name", name: { text: 1 } },
          { ...base, id: "vendor/odd-name" },
        ],
      },
      new Date("2026-10-03T12:00:00.000Z"),
    ).map((model) => [model.id, model.label]);
    expect(ids).toEqual([
      ["vendor/odd-name", "vendor/odd-name"],
      ["vendor/retiring", "vendor/retiring"],
    ]);
  });

  it("only marks recommendations that are present and eligible now", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      streamed({
        data: recorded.data.filter(
          (raw) =>
            (raw as { id?: unknown })?.id !== "openai/gpt-6-luna" &&
            (raw as { id?: unknown })?.id !== "z-ai/glm-5.3",
        ),
      }),
    );
    const { eligibleInterviewModels } = await load();
    const recommended = (await eligibleInterviewModels()).models.filter(
      (model) => model.recommended,
    );
    expect(recommended.map((model) => [model.id, model.rank])).toEqual([
      ["deepseek/deepseek-v4.1-flash", 2],
      ["google/gemini-3.8-flash", 3],
      ["anthropic/claude-sonnet-5.5", 5],
      ["openai/gpt-6.1-sol", 6],
    ]);
  });

  it("serves the last good catalog as stale when a refresh fails, within a cap", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-10-03T00:00:00.000Z"));
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(streamed(recorded));
      const providers = await load();
      const fresh = await providers.eligibleInterviewModels();
      expect(fresh.fetchedAt).toBe("2026-10-03T00:00:00.000Z");

      vi.setSystemTime(new Date("2026-10-03T00:06:00.000Z"));
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
      const stale = await providers.eligibleInterviewModels();
      expect(stale.stale).toBe(true);
      expect(stale.models).toEqual(fresh.models);
      expect(stale.fetchedAt).toBe(fresh.fetchedAt);
      expect(await providers.interviewModels()).toEqual(
        fresh.models.map((model) => model.id),
      );
      // The failed refresh backs off instead of refetching on every call.
      expect(fetchMock).toHaveBeenCalledTimes(2);

      vi.setSystemTime(new Date("2026-10-03T00:08:00.000Z"));
      fetchMock.mockResolvedValueOnce(streamed(recorded));
      const recovered = await providers.eligibleInterviewModels();
      expect(recovered.stale).toBe(false);
      expect(recovered.fetchedAt).toBe("2026-10-03T00:08:00.000Z");

      vi.setSystemTime(new Date("2026-10-04T00:09:00.000Z"));
      fetchMock.mockRejectedValue(new TypeError("synthetic network failure"));
      await expect(providers.eligibleInterviewModels()).rejects.toThrow(
        "interviewProviderUnavailable",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("shares one in-flight refresh between concurrent callers", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => streamed(recorded));
    const { eligibleInterviewModels } = await load();
    const [left, right] = await Promise.all([
      eligibleInterviewModels(),
      eligibleInterviewModels(),
    ]);
    expect(left.models).toEqual(right.models);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
