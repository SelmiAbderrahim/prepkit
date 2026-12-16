// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const unsubscribeNotifications = vi.hoisted(() => vi.fn());
vi.mock("@/server/db/client", () => ({ db: {} }));
vi.mock("@/server/prepkit/notifications", () => ({ unsubscribeNotifications }));

import { signNotificationToken } from "@/server/prepkit/notification-tokens";
import { GET, POST } from "./route";

const USER = "67000000-0000-4000-8000-0000000000aa";
vi.stubEnv(
  "PREPKIT_NEWSLETTER_SECRET",
  "synthetic-notification-secret-32-chars",
);

const post = (token: string, body: Record<string, string>) =>
  POST(
    new Request(
      `http://localhost/api/prepkit/notifications/unsubscribe?token=${encodeURIComponent(token)}`,
      { method: "POST", body: new URLSearchParams(body) },
    ),
  );

beforeEach(() => {
  unsubscribeNotifications.mockReset();
});

describe("notification one-click unsubscribe", () => {
  it("works without a session for a mail provider's POST", async () => {
    const token = signNotificationToken({ s: USER, c: "drill_reminders" });
    const response = await post(token, { "List-Unsubscribe": "One-Click" });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(unsubscribeNotifications).toHaveBeenCalledWith(
      expect.anything(),
      USER,
      "drill_reminders",
    );
  });

  it("sends the page form back to its localized result", async () => {
    const token = signNotificationToken({ s: USER, c: "lifecycle" });
    const done = await post(token, { page: "1", locale: "ar" });
    expect(done.status).toBe(303);
    expect(done.headers.get("location")).toBe(
      "http://localhost:3000/ar/notifications/unsubscribe?state=done",
    );
    unsubscribeNotifications.mockRejectedValue(new Error("db down"));
    expect(
      (await post(token, { page: "1", locale: "en" })).headers.get("location"),
    ).toContain("state=error");
    expect((await post(token, {})).status).toBe(503);
  });

  it("refuses a bad token and never acts on GET", async () => {
    expect((await post("nope", {})).status).toBe(400);
    expect(
      (await post("nope", { page: "1", locale: "fr" })).headers.get("location"),
    ).toBe("http://localhost:3000/fr/notifications/unsubscribe?state=invalid");
    expect(GET().status).toBe(405);
    expect(unsubscribeNotifications).not.toHaveBeenCalled();
  });
});
