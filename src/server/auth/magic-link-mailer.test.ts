import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  __getEmailOutbox,
  __resetEmailOutbox,
  __setEmailClientForTesting,
  createInMemoryClient,
} from "@/server/email";

import {
  __getMagicLinkOutbox,
  __resetMagicLinkOutbox,
  sendMagicLinkEmail,
} from "./magic-link-mailer";

describe("sendMagicLinkEmail", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  beforeEach(() => {
    __resetMagicLinkOutbox();
    __resetEmailOutbox();
    __setEmailClientForTesting(createInMemoryClient());
  });

  afterEach(() => {
    __setEmailClientForTesting(null);
    (process.env as Record<string, string | undefined>).NODE_ENV =
      originalNodeEnv;
  });

  it("records the sign-in link and ships it through the email pipeline", async () => {
    await sendMagicLinkEmail({
      email: "user@example.com",
      url: "https://app.test/login?token=t",
      locale: "en",
    });
    const links = __getMagicLinkOutbox();
    expect(links).toHaveLength(1);
    expect(links[0]?.locale).toBe("en");

    const email = __getEmailOutbox();
    expect(email).toHaveLength(1);
    expect(email[0]?.kind).toBe("magicLink");
    expect(email[0]?.subject).toBe("Your sign-in link");
  });

  it("does not throw when the provider rejects the send", async () => {
    __setEmailClientForTesting(createInMemoryClient({ failOn: () => true }));
    await expect(
      sendMagicLinkEmail({
        email: "user@example.com",
        url: "https://app.test/login?token=t",
      }),
    ).resolves.toBeUndefined();
  });

  it("PK55-007 delivers in production without retaining either bearer-link outbox", async () => {
    const client = createInMemoryClient();
    __setEmailClientForTesting(client);
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    await sendMagicLinkEmail({
      email: "member@example.invalid",
      url: "https://app.example.invalid/sign-in#synthetic-bearer",
      locale: "en",
    });
    expect(client.calls).toHaveLength(1);
    expect(__getMagicLinkOutbox()).toEqual([]);
    expect(__getEmailOutbox()).toEqual([]);
  });
});
