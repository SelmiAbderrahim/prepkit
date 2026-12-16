import { describe, expect, it, vi } from "vitest";

import { createResendClient } from "./client";
import { isReservedRecipient, liveEmailBlock } from "./guard";

describe("live email guard", () => {
  it("blocks every send from a test runtime", () => {
    expect(liveEmailBlock("a@gmail.com", { VITEST: "true" })).toBe(
      "test_runtime",
    );
    expect(liveEmailBlock("a@gmail.com", { NODE_ENV: "test" })).toBe(
      "test_runtime",
    );
  });

  it("blocks every send from an e2e runtime, real inbox included (prompt 70 N-3.1)", () => {
    expect(
      liveEmailBlock("Support <support@prepkit.dev>", {
        NODE_ENV: "production",
        E2E_ENABLED: "true",
      }),
    ).toBe("e2e_runtime");
    expect(
      liveEmailBlock("support@prepkit.dev", {
        NODE_ENV: "production",
        E2E_ENABLED: "false",
      }),
    ).toBeNull();
  });

  it("blocks reserved recipient domains outside tests", () => {
    const prod = { NODE_ENV: "production" };
    for (const to of [
      "ud@test.local",
      "a@example.test",
      "a@x.invalid",
      "a@localhost",
      "Buyer <b@example.com>",
      "a@EXAMPLE.ORG.",
    ]) {
      expect(liveEmailBlock(to, prod)).toBe("reserved_recipient");
    }
    expect(liveEmailBlock(["a@gmail.com", "b@example.net"], prod)).toBe(
      "reserved_recipient",
    );
    expect(liveEmailBlock("a@gmail.com", prod)).toBeNull();
    expect(liveEmailBlock("Support <support@prepkit.dev>", prod)).toBeNull();
    expect(isReservedRecipient("a@contest.dev")).toBe(false);
    expect(isReservedRecipient("a@myexample.com")).toBe(false);
  });

  it("never reaches the network from the real Resend transport under Vitest", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const client = createResendClient({ apiKey: "re_live_key_value" });
    await expect(
      client.send({
        from: "PrepKit <noreply@example.com>",
        to: "ud@test.local",
        subject: "Your receipt",
        html: "<p>x</p>",
        text: "x",
      }),
    ).resolves.toEqual({ ok: false, status: 0, reason: "test_runtime" });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
    warn.mockRestore();
  });
});
