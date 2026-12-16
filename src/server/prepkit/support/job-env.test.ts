import { expect, it } from "vitest";
import { validateSupportJobEnv } from "./job-env";
const configured = {
  DATABASE_URL: "postgres://app@localhost/fixture",
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  RESEND_API_KEY: "re_synthetic_only",
  SUPPORT_FROM_EMAIL: "Support <support@example.test>",
  SUPPORT_INBOX_EMAIL: "support@example.test",
};
it("validates only active support job configuration", () => {
  expect(validateSupportJobEnv(configured).SUPPORT_INBOUND_ENABLED).toBe(
    "false",
  );
});
it("requires a signing secret for receiving and matching application origins", () => {
  expect(() =>
    validateSupportJobEnv({ ...configured, SUPPORT_INBOUND_ENABLED: "true" }),
  ).toThrow("Support maintenance configuration is incomplete");
  expect(() =>
    validateSupportJobEnv({
      ...configured,
      APP_URL: "https://elsewhere.example.test",
    }),
  ).toThrow("Support maintenance configuration is incomplete");
});
it("does not include invalid secret values in errors", () => {
  expect(() =>
    validateSupportJobEnv({ ...configured, RESEND_API_KEY: "secret" }),
  ).toThrow(/^Support maintenance configuration is incomplete$/);
});

it("reports malformed application URLs without echoing the input", () => {
  expect(() =>
    validateSupportJobEnv({ ...configured, APP_URL: "invalid-secret-url" }),
  ).toThrow(/^Support maintenance configuration is incomplete$/);
});
