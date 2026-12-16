import { afterEach, describe, expect, it, vi } from "vitest";

import { botDefenseEnabled, verifyBotToken } from "./bot-defense";

const RESET_ENV = () => {
  delete process.env.BOT_DEFENSE_PROVIDER;
  delete process.env.BOT_DEFENSE_SECRET;
};

describe("verifyBotToken", () => {
  afterEach(() => {
    RESET_ENV();
  });

  it("is skipped when no provider is configured", async () => {
    RESET_ENV();
    const res = await verifyBotToken("anything");
    expect(res).toEqual({ ok: true, skipped: true });
    expect(botDefenseEnabled()).toBe(false);
  });

  it("is skipped when provider is set but secret is missing", async () => {
    process.env.BOT_DEFENSE_PROVIDER = "turnstile";
    delete process.env.BOT_DEFENSE_SECRET;
    const res = await verifyBotToken("token");
    expect(res).toEqual({ ok: true, skipped: true, provider: "turnstile" });
  });

  it("returns missing_token when provider is configured but no token supplied", async () => {
    process.env.BOT_DEFENSE_PROVIDER = "turnstile";
    process.env.BOT_DEFENSE_SECRET = "shh";
    const res = await verifyBotToken(undefined);
    expect(res).toEqual({ ok: false, reason: "missing_token" });
  });

  it("returns ok on a successful provider response", async () => {
    process.env.BOT_DEFENSE_PROVIDER = "hcaptcha";
    process.env.BOT_DEFENSE_SECRET = "shh";
    const fakeFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ success: true }), { status: 200 }),
    );
    const res = await verifyBotToken("good", {
      fetch: fakeFetch as unknown as typeof globalThis.fetch,
    });
    expect(res).toEqual({ ok: true, skipped: false, provider: "hcaptcha" });
    expect(fakeFetch).toHaveBeenCalledOnce();
  });

  it("returns verification_failed on a rejected token", async () => {
    process.env.BOT_DEFENSE_PROVIDER = "turnstile";
    process.env.BOT_DEFENSE_SECRET = "shh";
    const fakeFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ success: false }), { status: 200 }),
    );
    const res = await verifyBotToken("bad", {
      fetch: fakeFetch as unknown as typeof globalThis.fetch,
    });
    expect(res).toEqual({ ok: false, reason: "verification_failed" });
  });

  it("returns verification_failed on a network error", async () => {
    process.env.BOT_DEFENSE_PROVIDER = "turnstile";
    process.env.BOT_DEFENSE_SECRET = "shh";
    const fakeFetch = vi.fn(async () => {
      throw new Error("network down");
    });
    const res = await verifyBotToken("x", {
      fetch: fakeFetch as unknown as typeof globalThis.fetch,
    });
    expect(res).toEqual({ ok: false, reason: "verification_failed" });
  });
});
