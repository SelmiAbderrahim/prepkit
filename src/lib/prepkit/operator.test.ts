import { describe, expect, it } from "vitest";

import { LANDING_FOUNDER } from "./founder";
import { missingOperatorFacts, operatorConfig } from "./operator";
import {
  OPERATOR_ENV_FIELDS,
  REQUIRED_OPERATOR_ENV_FIELDS,
} from "./operator-fields";

describe("typed operator config (prompt 62 P0-2)", () => {
  it("reads trimmed facts and leaves missing ones null", () => {
    const config = operatorConfig({
      PREPKIT_LEGAL_ENTITY: "  Fixture Operator  ",
      PREPKIT_GOVERNING_LAW: " ",
      TRUSTED_PROXY_HOPS: 1,
    });
    expect(config.entity).toBe("Fixture Operator");
    expect(config.law).toBeNull();
    expect(config.address).toBeNull();
  });

  it("credits maintainers from the homepage founder source", () => {
    expect(operatorConfig({}).maintainers).toEqual([
      { name: LANDING_FOUNDER.name, profiles: LANDING_FOUNDER.profiles },
    ]);
  });

  it("lists every missing env variable by name, never by value", () => {
    // Prompt 71 P2.1: only required facts are "missing"; optional ones
    // (share capital, its currency, the source repository) never are.
    expect(missingOperatorFacts({})).toEqual(
      Object.values(REQUIRED_OPERATOR_ENV_FIELDS),
    );
    const all = Object.fromEntries(
      Object.values(OPERATOR_ENV_FIELDS).map((key) => [key, "set"]),
    );
    expect(missingOperatorFacts(all)).toEqual([]);
  });
});

describe("link-valued operator facts (prompt 70 P0-1 hardening)", () => {
  it("keeps http(s) URLs and drops any other scheme", async () => {
    const { operatorConfig, webUrlOrNull } = await import("./operator");
    expect(webUrlOrNull("https://example.invalid/a")).toBe(
      "https://example.invalid/a",
    );
    expect(webUrlOrNull("http://example.invalid")).toBe(
      "http://example.invalid",
    );
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "not a url"])
      expect(webUrlOrNull(bad)).toBeNull();
    const config = operatorConfig({
      PREPKIT_DMCA_AGENT_URL: "javascript:alert(1)",
      PREPKIT_SOURCE_REPOSITORY_URL: "https://example.invalid/src",
    });
    expect(config.dmca).toBeNull();
    expect(config.sourceRepositoryUrl).toBe("https://example.invalid/src");
  });
});
