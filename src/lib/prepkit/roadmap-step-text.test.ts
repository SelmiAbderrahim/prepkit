import { describe, expect, it } from "vitest";

import { stepDescription } from "./roadmap-step-text";

describe("stepDescription (prompt 62 P1-30)", () => {
  it.each([
    "“AWS EC2” is a step under Compute in the Cloud Data Engineering roadmap.",
    "The Cloud Data Engineering roadmap starts with “Compute”.",
    "",
    "   ",
  ])("hides template filler: %s", (text) => {
    expect(stepDescription(text)).toBeNull();
  });

  it("keeps the real sub-topic sentence after the template", () => {
    expect(
      stepDescription(
        "“Storage” is a step under Cloud in the Data roadmap. It covers S3, GCS, and more.",
      ),
    ).toBe("It covers S3, GCS, and more.");
  });

  it("returns real descriptions unchanged", () => {
    const text = "Learn how a load balancer spreads traffic across servers.";
    expect(stepDescription(text)).toBe(text);
    expect(stepDescription(null)).toBeNull();
  });
});
