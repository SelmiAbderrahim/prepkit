// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  __getEmailOutbox,
  __resetEmailOutbox,
  __setEmailClientForTesting,
  createInMemoryClient,
  sendEmail,
} from "./index";

beforeEach(() => __resetEmailOutbox());
afterEach(() => __setEmailClientForTesting(null));

describe("newsletter email pipeline", () => {
  it("passes RFC 8058 headers through the recorded and Resend boundaries", async () => {
    const client = createInMemoryClient();
    __setEmailClientForTesting(client);
    const oneClick =
      "https://prepkit.example/api/prepkit/newsletter/unsubscribe?token=synthetic";
    await expect(
      sendEmail({
        kind: "newsletterConfirm",
        to: " NEWSLETTER@EXAMPLE.INVALID ",
        locale: "ar",
        confirmUrl:
          "https://prepkit.example/ar/newsletter/confirm#token=synthetic",
        manageUrl:
          "https://prepkit.example/ar/newsletter/preferences#token=synthetic",
        unsubscribeUrl:
          "https://prepkit.example/ar/newsletter/unsubscribe#token=synthetic",
        oneClickUnsubscribeUrl: oneClick,
      }),
    ).resolves.toEqual({ ok: true });
    const expected = {
      "List-Unsubscribe": `<${oneClick}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    };
    expect(__getEmailOutbox()[0]).toMatchObject({
      to: "newsletter@example.invalid",
      kind: "newsletterConfirm",
      locale: "ar",
      headers: expected,
    });
    expect(client.calls[0]).toMatchObject({
      to: "newsletter@example.invalid",
      headers: expected,
      tags: [{ name: "category", value: "newsletterConfirm" }],
    });
  });

  it("sends the unsubscribe receipt without list headers", async () => {
    const client = createInMemoryClient();
    __setEmailClientForTesting(client);
    await expect(
      sendEmail({
        kind: "newsletterUnsubscribed",
        to: "newsletter@example.invalid",
        locale: "en",
        subscribeUrl: "https://prepkit.example/en/newsletter",
      }),
    ).resolves.toEqual({ ok: true });
    expect(__getEmailOutbox()[0]).toMatchObject({
      kind: "newsletterUnsubscribed",
    });
    expect(__getEmailOutbox()[0]).not.toHaveProperty("headers");
    expect(client.calls[0]).not.toHaveProperty("headers");
  });
});
