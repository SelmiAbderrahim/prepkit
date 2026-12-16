import { describe, expect, it } from "vitest";
import {
  extractSupportReply,
  parseSupportToken,
  supportCreate,
  supportEmailIsAutomatic,
  supportPublicId,
  supportReferences,
  supportReply,
  supportShouldClose,
  supportStatusAfter,
} from "./support";
describe("support contract", () => {
  it("matches only a bracketed ticket token", () => {
    expect(parseSupportToken("Re: [PK-1A2B3C] Help")).toBe("PK-1A2B3C");
    expect(parseSupportToken("PK-1A2B3C-no")).toBeNull();
  });
  it("strips quotes and signatures without rendering HTML", () => {
    expect(extractSupportReply("Thanks\n\nOn Tuesday Jane wrote:\n> old")).toBe(
      "Thanks",
    );
    expect(extractSupportReply("Reply\n-- \nJane")).toBe("Reply");
    expect(extractSupportReply("<script>text</script>\n> old")).toBe(
      "<script>text</script>",
    );
  });
  it("ignores automatic mail", () => {
    expect(supportEmailIsAutomatic({ "Auto-Submitted": "auto-replied" })).toBe(
      true,
    );
    expect(supportEmailIsAutomatic({ Precedence: "bulk" })).toBe(true);
    expect(supportEmailIsAutomatic({ "Auto-Submitted": "no" })).toBe(false);
  });
  it("enforces transitions and preserves closed requests", () => {
    expect(supportStatusAfter("resolved", "member")).toBe("awaiting_staff");
    expect(supportStatusAfter("open", "staff")).toBe("awaiting_member");
    expect(() => supportStatusAfter("closed", "member")).toThrow();
  });
  it("validates length and rejects header injection", () => {
    const valid = {
      requestId: crypto.randomUUID(),
      subject: "Account help",
      category: "account",
      body: "Please help me access my account.",
      locale: "en",
    };
    expect(supportCreate.safeParse(valid).success).toBe(true);
    expect(
      supportCreate.safeParse({
        ...valid,
        subject: "Hello\nBcc: victim@example.com",
      }).success,
    ).toBe(false);
    expect(supportCreate.safeParse({ ...valid, body: "short" }).success).toBe(
      false,
    );
  });
});

it("rejects replies consisting only of stripped control characters", () => {
  expect(
    supportReply.safeParse({
      requestId: crypto.randomUUID(),
      publicId: "PK-1A2B3C",
      body: "\u0001\u0002",
    }).success,
  ).toBe(false);
});
it("closes only inactive resolved or awaiting-member requests at fourteen days", () => {
  const last = new Date("2026-09-01T00:00:00Z");
  expect(
    supportShouldClose(
      "awaiting_member",
      last,
      new Date("2026-09-15T00:00:00Z"),
    ),
  ).toBe(true);
  expect(
    supportShouldClose("resolved", last, new Date("2026-09-14T23:59:59Z")),
  ).toBe(false);
  expect(
    supportShouldClose(
      "awaiting_staff",
      last,
      new Date("2026-10-01T00:00:00Z"),
    ),
  ).toBe(false);
});

it("removes database-invalid controls from extracted inbound replies", () => {
  expect(extractSupportReply("Thanks\u0000\u0007")).toBe("Thanks");
});

it("matches immediate reply IDs before older reference history", () => {
  expect(
    supportReferences({
      "In-Reply-To": "<recent@test>",
      References: "<old@test> <recent@test>",
    }),
  ).toEqual(["<recent@test>", "<old@test>"]);
});

it("normalizes lowercase route IDs to the stored public ID", () => {
  expect(supportPublicId.parse("pk-1a2b3c")).toBe("PK-1A2B3C");
});
