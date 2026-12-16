// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { locales } from "@/lib/i18n/config";
import {
  __getEmailOutbox,
  __resetEmailOutbox,
  __setEmailClientForTesting,
  createInMemoryClient,
  sendEmail,
} from "@/server/email";

import {
  renderSubmissionDecision,
  renderSubmissionVerification,
} from "./submission";

beforeEach(() => __resetEmailOutbox());
afterEach(() => __setEmailClientForTesting(null));

describe("localized submission transactional email", () => {
  it.each(locales)(
    "renders verification and every decision in %s",
    (locale) => {
      const verification = renderSubmissionVerification({
        locale,
        title: '<Synthetic & "safe">',
        verificationCode: "fixture-code",
      });
      expect(verification.subject.trim()).not.toBe("");
      expect(verification.html).toContain(`lang="`);
      expect(verification.html).toContain(
        `dir="${locale === "ar" ? "rtl" : "ltr"}"`,
      );
      expect(verification.html).toContain(
        "&lt;Synthetic &amp; &quot;safe&quot;&gt;",
      );
      expect(verification.text).toContain("fixture-code");
      for (const decision of [
        "approved",
        "rejected",
        "needs_changes",
      ] as const) {
        const rendered = renderSubmissionDecision({
          locale,
          title: "Synthetic title",
          decision,
          notes: decision === "approved" ? null : "Public decision note.",
        });
        expect(rendered.subject.trim()).not.toBe("");
        expect(rendered.html).toContain("PrepKit");
        expect(rendered.text).toContain("Synthetic title");
        expect(rendered.text.includes("Public decision note.")).toBe(
          decision !== "approved",
        );
      }
    },
  );

  it.each(["en", "ar"] as const)(
    "records a sanitized %s transport payload without moderator identity",
    async (locale) => {
      const client = createInMemoryClient();
      __setEmailClientForTesting(client);
      await expect(
        sendEmail({
          kind: "submissionDecision",
          to: "Submitter@Example.invalid",
          locale,
          title: "Synthetic title",
          decision: "needs_changes",
          notes: "Add a source.",
        }),
      ).resolves.toEqual({ ok: true });
      expect(client.calls).toHaveLength(1);
      expect(client.calls[0]).toMatchObject({
        to: "submitter@example.invalid",
        tags: [{ name: "category", value: "submissionDecision" }],
      });
      const serialized = JSON.stringify(client.calls[0]);
      expect(serialized).not.toMatch(/moderator|actorUserId|decidedBy/i);
      expect(__getEmailOutbox()).toHaveLength(1);
      expect(__getEmailOutbox()[0]).toMatchObject({
        locale,
        kind: "submissionDecision",
      });
    },
  );

  it("records the email but reports a simulated provider failure", async () => {
    const client = createInMemoryClient({ failOn: () => true });
    __setEmailClientForTesting(client);
    await expect(
      sendEmail({
        kind: "submissionVerify",
        to: "guest@example.invalid",
        locale: "en",
        title: "Synthetic title",
        verificationCode: "fixture-code",
      }),
    ).resolves.toEqual({ ok: false, reason: "provider_500" });
    expect(client.calls).toHaveLength(1);
    expect(__getEmailOutbox()).toHaveLength(1);
  });
});
