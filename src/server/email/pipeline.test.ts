import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Locale } from "@/lib/i18n/config";
import { createInMemoryClient } from "./client";
import { __getEmailOutbox, __resetEmailOutbox, record } from "./outbox";
import { __setEmailClientForTesting, sendEmail } from "./pipeline";

describe("sendEmail pipeline", () => {
  beforeEach(() => {
    __resetEmailOutbox();
    __setEmailClientForTesting(null);
  });

  afterEach(() => {
    __setEmailClientForTesting(null);
  });

  it("records the rendered envelope in the outbox", async () => {
    const client = createInMemoryClient();
    __setEmailClientForTesting(client);
    const result = await sendEmail({
      kind: "magicLink",
      to: "Member@Example.com",
      locale: "en",
      signInUrl: "https://app.test/sign-in?token=t",
    });
    expect(result.ok).toBe(true);
    const outbox = __getEmailOutbox();
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.to).toBe("member@example.com");
    expect(outbox[0]?.kind).toBe("magicLink");
    expect(outbox[0]?.subject).toBe("Your sign-in link");
    expect(client.calls).toHaveLength(1);
    expect(client.calls[0]?.tags?.[0]).toEqual({
      name: "category",
      value: "magicLink",
    });
  });

  it("returns ok:false but never throws on provider failure", async () => {
    const client = createInMemoryClient({ failOn: () => true });
    __setEmailClientForTesting(client);
    const result = await sendEmail({
      kind: "magicLink",
      to: "x@example.com",
      locale: "en",
      signInUrl: "https://app.test/login?token=t",
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("provider_500");
    // Outbox still records — useful for ops to see what would have shipped.
    expect(__getEmailOutbox()).toHaveLength(1);
  });

  it("forces the recorded transport for Playwright without using a present provider key", async () => {
    const previousSwitch = process.env.PLAYWRIGHT_IN_MEMORY_EMAIL;
    const previousKey = process.env.RESEND_API_KEY;
    process.env.PLAYWRIGHT_IN_MEMORY_EMAIL = "1";
    process.env.RESEND_API_KEY = "synthetic-provider-key";
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    __setEmailClientForTesting(null);
    try {
      await expect(
        sendEmail({
          kind: "magicLink",
          to: "playwright@example.invalid",
          locale: "en",
          signInUrl: "https://app.test/sign-in",
        }),
      ).resolves.toEqual({ ok: true });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(__getEmailOutbox()).toHaveLength(1);
    } finally {
      fetchSpy.mockRestore();
      if (previousSwitch === undefined)
        delete process.env.PLAYWRIGHT_IN_MEMORY_EMAIL;
      else process.env.PLAYWRIGHT_IN_MEMORY_EMAIL = previousSwitch;
      if (previousKey === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = previousKey;
      __setEmailClientForTesting(null);
    }
  });

  it("rejects empty recipient cleanly", async () => {
    const result = await sendEmail({
      kind: "magicLink",
      to: "   ",
      locale: "en",
      signInUrl: "https://app.test/login?token=t",
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("missing_to");
  });

  it("does not crash if the transport throws unexpectedly", async () => {
    __setEmailClientForTesting({
      async send() {
        throw new Error("kaboom");
      },
    });
    const result = await sendEmail({
      kind: "magicLink",
      to: "x@example.com",
      locale: "en",
      signInUrl: "https://app.test/login?token=t",
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("transport_threw");
  });

  it("never leaks secret-shaped strings into the rendered output", async () => {
    const client = createInMemoryClient();
    __setEmailClientForTesting(client);
    // The URL carries a token; it is necessary in the body, but it is escaped
    // and never split into a plain "key=value" disclosure.
    for (const locale of [
      "en",
      "es",
      "fr",
      "de",
      "ar",
      "ru",
      "zh",
      "ja",
    ] as Locale[]) {
      const out = await sendEmail({
        kind: "magicLink",
        to: "x@example.com",
        locale,
        signInUrl: "https://app.test/login?token=opaque",
      });
      expect(out.ok).toBe(true);
    }
    // The rendered html/text MUST NOT include any of these sentinels.
    // (We DO allow the word "password" in copy like "no password
    // needed" — what we forbid is shapes that look like a real secret.)
    for (const c of client.calls) {
      expect(c.html).not.toMatch(/api[_-]?key\s*[:=]/i);
      expect(c.html).not.toMatch(/\bsk_[a-z0-9]{16,}/i);
      expect(c.html).not.toMatch(/\bre_[a-z0-9]{16,}/i);
      expect(c.html).not.toMatch(/RESEND_API_KEY/);
      expect(c.html).not.toMatch(/\b\d{3}-\d{2}-\d{4}\b/);
      expect(c.text).not.toMatch(/api[_-]?key\s*[:=]/i);
      expect(c.text).not.toMatch(/\b\d{3}-\d{2}-\d{4}\b/);
    }
  });

  it("does not log the recipient or full URL", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    __setEmailClientForTesting({
      async send() {
        return { ok: false, status: 500, reason: "boom" };
      },
    });
    await sendEmail({
      kind: "magicLink",
      to: "alice@example.com",
      locale: "en",
      signInUrl: "https://app.test/login?token=verysecrettoken",
    });
    // pipeline itself doesn't log — only the magic-link mailer does.
    // We assert the spy ran without finding the email/token in its
    // argument bag.
    for (const call of warn.mock.calls) {
      const text = JSON.stringify(call);
      expect(text).not.toContain("alice@example.com");
      expect(text).not.toContain("verysecrettoken");
    }
    warn.mockRestore();
  });

  it("covers defaults, cached transport, render failures, and provider fallback", async () => {
    const previous = {
      key: process.env.RESEND_API_KEY,
      from: process.env.RESEND_FROM_EMAIL,
      name: process.env.RESEND_FROM_NAME,
      url: process.env.NEXT_PUBLIC_APP_URL,
    };
    const originalFetch = globalThis.fetch;
    process.env.RESEND_API_KEY = "recorded-resend-key";
    process.env.RESEND_FROM_EMAIL = "sender@example.invalid";
    process.env.RESEND_FROM_NAME = "PrepKit Tests";
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "recorded-message" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    __setEmailClientForTesting(null);
    await expect(
      sendEmail({
        kind: "magicLink",
        to: "resend@example.invalid",
        locale: "en",
        signInUrl: "https://app.test/sign-in",
      }),
    ).resolves.toEqual({ ok: true });
    // A real key under Vitest still resolves the in-memory transport.
    expect(globalThis.fetch).not.toHaveBeenCalled();
    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_FROM_EMAIL;
    process.env.RESEND_FROM_NAME = "";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000/path";
    __setEmailClientForTesting(null);
    try {
      const defaultWarn = vi
        .spyOn(console, "warn")
        .mockImplementation(() => {});
      await expect(
        sendEmail({
          kind: "magicLink",
          to: "default@example.invalid",
          signInUrl: "https://app.test/sign-in",
        } as never),
      ).resolves.toEqual({ ok: false, reason: "render_failed" });
      defaultWarn.mockRestore();
      await expect(
        sendEmail({
          kind: "magicLink",
          to: "cached@example.invalid",
          locale: "en",
          signInUrl: "https://app.test/sign-in",
        }),
      ).resolves.toEqual({ ok: true });

      delete process.env.NEXT_PUBLIC_APP_URL;
      process.env.RESEND_FROM_NAME = "";
      await sendEmail({
        kind: "magicLink",
        to: "no-origin@example.invalid",
        locale: "en",
        signInUrl: "https://app.test/sign-in",
      });
      process.env.NEXT_PUBLIC_APP_URL = "";
      await sendEmail({
        kind: "magicLink",
        to: "localhost@example.invalid",
        locale: "en",
        signInUrl: "https://app.test/sign-in",
      });
      await expect(
        sendEmail({
          kind: "magicLink",
          to: "cached-again@example.invalid",
          locale: "en",
          signInUrl: "https://app.test/sign-in",
        }),
      ).resolves.toEqual({ ok: true });

      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      await expect(
        sendEmail({
          kind: "submissionVerify",
          to: "render@example.invalid",
          locale: "not-a-locale",
          title: "Fixture",
          verificationCode: "token",
        } as never),
      ).resolves.toEqual({ ok: false, reason: "render_failed" });
      expect(warn).toHaveBeenCalledWith(
        "email render failed",
        expect.objectContaining({ to: "r***r@example.invalid" }),
      );
      warn.mockRestore();

      const unknownWarn = vi
        .spyOn(console, "warn")
        .mockImplementation(() => {});
      const malformed = {
        kind: "submissionVerify",
        to: "unknown@example.invalid",
        locale: "en",
        get title() {
          throw "synthetic render failure";
        },
        verificationCode: "token",
      };
      await expect(sendEmail(malformed as never)).resolves.toEqual({
        ok: false,
        reason: "render_failed",
      });
      expect(unknownWarn).toHaveBeenCalledWith(
        "email render failed",
        expect.objectContaining({ name: "unknown" }),
      );
      unknownWarn.mockRestore();

      __setEmailClientForTesting({
        async send() {
          return { ok: false, status: 0, reason: "offline" };
        },
      });
      await expect(
        sendEmail({
          kind: "magicLink",
          to: "status@example.invalid",
          locale: "en",
          signInUrl: "https://app.test/sign-in",
        }),
      ).resolves.toEqual({ ok: false, reason: "provider_error" });

      const thrown = vi.spyOn(console, "warn").mockImplementation(() => {});
      __setEmailClientForTesting({
        async send() {
          throw "non-error transport failure";
        },
      });
      await sendEmail({
        kind: "magicLink",
        to: "throw@example.invalid",
        locale: "en",
        signInUrl: "https://app.test/sign-in",
      });
      expect(thrown).toHaveBeenCalledWith(
        "email transport threw",
        expect.objectContaining({ name: "unknown" }),
      );
      thrown.mockRestore();
    } finally {
      if (previous.key === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = previous.key;
      if (previous.from === undefined) delete process.env.RESEND_FROM_EMAIL;
      else process.env.RESEND_FROM_EMAIL = previous.from;
      if (previous.name === undefined) delete process.env.RESEND_FROM_NAME;
      else process.env.RESEND_FROM_NAME = previous.name;
      if (previous.url === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
      else process.env.NEXT_PUBLIC_APP_URL = previous.url;
      globalThis.fetch = originalFetch;
    }
  });

  it("keeps only the newest 200 recorded messages", () => {
    for (let index = 0; index < 201; index += 1) {
      record({
        to: `${index}@example.invalid`,
        subject: "Synthetic",
        html: "<p>Synthetic</p>",
        text: "Synthetic",
        locale: "en",
        kind: "submissionVerify",
        sentAt: new Date(1_797_000_000_000 + index),
      });
    }
    expect(__getEmailOutbox()).toHaveLength(200);
    expect(__getEmailOutbox()[0]?.to).toBe("1@example.invalid");
  });
});
