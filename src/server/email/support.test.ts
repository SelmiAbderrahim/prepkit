// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { renderSupportEmail, verifySupportWebhook } from "./support";
vi.mock("@/lib/env", () => ({
  env: {
    NEXT_PUBLIC_APP_URL: "https://example.test",
    APP_URL: "https://example.test",
    SUPPORT_FROM_EMAIL: "Support <support@example.test>",
    SUPPORT_INBOX_EMAIL: "support@example.test",
    RESEND_WEBHOOK_SECRET: "whsec_dGVzdC10ZXN0LXRlc3QtdGVzdA==",
  },
}));
describe("support email", () => {
  it("escapes content and uses localized RTL envelope and separate routes", async () => {
    const ticket = {
      publicId: "PK-123ABC",
      subject: "Help <img>",
      userEmail: "member@example.test",
      locale: "ar",
      category: "account",
    };
    const confirmation = await renderSupportEmail(
      ticket,
      "<script>alert(1)</script>",
      "created_member",
    );
    expect(confirmation.html).not.toContain("<script>");
    expect(confirmation.html).toContain("&lt;script&gt;");
    expect(confirmation.html).toContain('dir="rtl"');
    expect(confirmation.text).toContain("/ar/member/support/PK-123ABC");
    const inbox = await renderSupportEmail(ticket, "Hello", "created_inbox");
    // Staff answer by email, so the inbox copy has no link to open.
    expect(inbox.text).not.toContain("/support/");
  });
  it("rejects missing and forged webhook signatures", () => {
    expect(() => verifySupportWebhook("{}", new Headers())).toThrow();
    expect(() =>
      verifySupportWebhook(
        "{}",
        new Headers({
          "svix-id": "a",
          "svix-timestamp": String(Date.now() / 1000),
          "svix-signature": "v1,fake",
        }),
      ),
    ).toThrow();
  });
});
