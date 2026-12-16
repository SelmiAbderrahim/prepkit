import { expect, it } from "vitest";
import { authenticatedSupportSender } from "./inbound-auth";
it("accepts only provider-reported aligned authentication, never sender-supplied headers", () => {
  expect(
    authenticatedSupportSender({
      authentication: { spf: "pass", dkim: "pass", dmarc: "pass" },
    }),
  ).toBe(true);
  expect(
    authenticatedSupportSender({
      authentication: { spf: "pass", dkim: "pass", dmarc: "fail" },
    }),
  ).toBe(false);
  expect(
    authenticatedSupportSender({
      headers: { "Authentication-Results": "attacker; dmarc=pass" },
    }),
  ).toBe(false);
  expect(authenticatedSupportSender({})).toBe(false);
  expect(
    authenticatedSupportSender({
      authentication: { dmarc: "pass", spf: "fail", dkim: "fail" },
    }),
  ).toBe(false);
});
