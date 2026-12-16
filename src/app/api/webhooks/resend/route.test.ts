// @vitest-environment node
import { expect, it, vi } from "vitest";
vi.mock("@/lib/env", () => ({
  env: {
    SUPPORT_INBOUND_ENABLED: "true",
    RESEND_WEBHOOK_SECRET: "whsec_dGVzdC10ZXN0LXRlc3QtdGVzdA==",
  },
}));
import { POST } from "./route";
it("rejects unsigned and forged payloads before writing receipts", async () => {
  const request = () =>
    new Request("https://example.test/api/webhooks/resend", {
      method: "POST",
      body: JSON.stringify({
        type: "email.received",
        data: { email_id: "test" },
      }),
    });
  expect((await POST(request())).status).toBe(400);
  const forged = request();
  forged.headers.set("svix-id", "event");
  forged.headers.set("svix-timestamp", String(Math.floor(Date.now() / 1000)));
  forged.headers.set("svix-signature", "v1,forged");
  expect((await POST(forged)).status).toBe(400);
});
