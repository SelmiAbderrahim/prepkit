import { describe, expect, it } from "vitest";

import {
  checkLength,
  counterStage,
  describedBy,
  fieldIds,
  firstInvalidField,
  hasErrors,
  isEmailAddress,
  isHttpsUrl,
} from "./form-validation";

describe("form validation rules (SF.5)", () => {
  it("checks trimmed length against required, min and max", () => {
    expect(checkLength("   ", { required: true })).toEqual({
      kind: "required",
    });
    expect(checkLength("", { min: 5 })).toBeNull();
    expect(checkLength(" abc ", { min: 5 })).toEqual({
      kind: "tooShort",
      min: 5,
    });
    expect(checkLength("abcdef", { max: 5 })).toEqual({
      kind: "tooLong",
      max: 5,
    });
    expect(checkLength(" abcde ", { required: true, min: 5, max: 5 })).toBe(
      null,
    );
  });

  it("accepts only credential-free https URLs and plausible addresses", () => {
    expect(isHttpsUrl(" https://example.invalid/path ")).toBe(true);
    expect(isHttpsUrl("http://example.invalid")).toBe(false);
    // Built at runtime so no credential-shaped literal sits in the source.
    const withUserinfo = new URL("https://example.invalid");
    withUserinfo.username = "user";
    withUserinfo.password = "pass";
    expect(isHttpsUrl(withUserinfo.toString())).toBe(false);
    expect(isHttpsUrl("not a url")).toBe(false);
    expect(isEmailAddress(" person@example.invalid ")).toBe(true);
    expect(isEmailAddress("person@example")).toBe(false);
  });

  it("finds the first invalid field in visual order", () => {
    const order = ["subject", "message", "email"] as const;
    expect(firstInvalidField(order, { email: "x", message: "y" })).toBe(
      "message",
    );
    expect(firstInvalidField(order, {})).toBeUndefined();
    expect(hasErrors({ subject: undefined })).toBe(false);
    expect(hasErrors({ subject: "required" })).toBe(true);
  });

  it("builds stable ids and drops empty describedby parts", () => {
    expect(fieldIds("f1", "subject")).toEqual({
      control: "f1-subject",
      hint: "f1-subject-hint",
      error: "f1-subject-error",
      counter: "f1-subject-counter",
    });
    expect(describedBy("a", null, false, undefined, "b")).toBe("a b");
    expect(describedBy(null, false)).toBeUndefined();
  });

  it("stages a counter so announcements happen only at thresholds", () => {
    const rule = { min: 20, max: 200 };
    expect(counterStage(0, rule)).toBe("empty");
    expect(counterStage(5, rule)).toBe("short");
    expect(counterStage(20, rule)).toBe("ok");
    expect(counterStage(179, rule)).toBe("ok");
    expect(counterStage(180, rule)).toBe("near");
    expect(counterStage(200, rule)).toBe("near");
    expect(counterStage(201, rule)).toBe("over");
    // Small limits still warn 10 characters ahead.
    expect(counterStage(30, { max: 40 })).toBe("near");
    expect(counterStage(3, {})).toBe("ok");
  });
});
