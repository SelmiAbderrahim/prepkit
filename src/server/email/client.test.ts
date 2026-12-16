import { describe, expect, it, vi } from "vitest";

import { createInMemoryClient, createResendClient } from "./client";

describe("createResendClient", () => {
  it("posts a JSON body with the bearer token to the Resend endpoint", async () => {
    const fetchImpl = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify({ id: "msg_123" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    const client = createResendClient({
      apiKey: "re_test_abcdef1234",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const out = await client.send({
      from: "App <noreply@example.com>",
      to: "x@example.com",
      subject: "hi",
      html: "<p>hi</p>",
      text: "hi",
      headers: { "List-Unsubscribe": "<https://example.invalid/u>" },
    });
    expect(out.ok).toBe(true);
    expect(out.ok && out.id).toBe("msg_123");
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [, init] = fetchImpl.mock.calls[0] as [unknown, RequestInit];
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).authorization).toBe(
      "Bearer re_test_abcdef1234",
    );
    expect(JSON.parse(String(init.body))).toMatchObject({
      headers: { "List-Unsubscribe": "<https://example.invalid/u>" },
    });
  });

  it("returns ok:false on non-2xx without throwing", async () => {
    const fetchImpl = vi.fn(
      async () => new Response("rate limited", { status: 429 }),
    );
    const client = createResendClient({
      apiKey: "re_test_abcdef1234",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const out = await client.send({
      from: "x",
      to: "x@example.com",
      subject: "s",
      html: "h",
      text: "t",
    });
    expect(out.ok).toBe(false);
    expect(!out.ok && out.status).toBe(429);
  });

  it("returns ok:false on network error without throwing", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("ECONNRESET");
    });
    const client = createResendClient({
      apiKey: "re_test_abcdef1234",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const out = await client.send({
      from: "x",
      to: "x@example.com",
      subject: "s",
      html: "h",
      text: "t",
    });
    expect(out.ok).toBe(false);
    expect(!out.ok && out.status).toBe(0);
  });

  it("uses deterministic fallbacks for an empty success and non-Error rejection", async () => {
    const empty = createResendClient({
      apiKey: "re_test_abcdef1234",
      fetchImpl: vi.fn(async () =>
        Response.json({}),
      ) as unknown as typeof fetch,
    });
    await expect(
      empty.send({
        from: "x",
        to: "x@example.com",
        subject: "s",
        html: "h",
        text: "t",
      }),
    ).resolves.toEqual({ ok: true, id: "" });

    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    const rejected = createResendClient({
      apiKey: "re_test_abcdef1234",
      fetchImpl: vi.fn(async () =>
        Promise.reject("synthetic"),
      ) as unknown as typeof fetch,
    });
    await expect(
      rejected.send({
        from: "x",
        to: "x@example.com",
        subject: "s",
        html: "h",
        text: "t",
      }),
    ).resolves.toEqual({ ok: false, status: 0, reason: "network_error" });
    expect(warning).toHaveBeenCalledWith(
      "resend send threw",
      expect.objectContaining({ name: "unknown" }),
    );
    warning.mockRestore();
  });

  it("rejects a missing api key at construction", () => {
    expect(() => createResendClient({ apiKey: "" })).toThrow(/apiKey/);
  });
});

describe("createInMemoryClient", () => {
  it("records calls and lets a test simulate failure", async () => {
    const c = createInMemoryClient({
      failOn: (i) => i.to === "fail@example.com",
    });
    const ok = await c.send({
      from: "x",
      to: "ok@example.com",
      subject: "s",
      html: "h",
      text: "t",
    });
    const fail = await c.send({
      from: "x",
      to: "fail@example.com",
      subject: "s",
      html: "h",
      text: "t",
    });
    expect(ok.ok).toBe(true);
    expect(fail.ok).toBe(false);
    expect(c.calls).toHaveLength(2);
    c.reset();
    expect(c.calls).toHaveLength(0);
  });
});
