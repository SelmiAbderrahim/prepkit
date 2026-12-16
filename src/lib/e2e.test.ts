import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { E2E_MIN_SECRET_LENGTH, e2eEnabled, e2eSeedSecret } from "./e2e";

const SECRET = "x".repeat(E2E_MIN_SECRET_LENGTH);

describe("Docker e2e build gate", () => {
  it("passes the opt-in flag through the Docker build as well as runtime", () => {
    const dockerfile = readFileSync("Dockerfile", "utf8");
    const compose = readFileSync("docker/compose/docker-compose.yml", "utf8");
    expect(compose).toContain("E2E_ENABLED: ${E2E_ENABLED:-}");
    expect(dockerfile).toContain("ARG E2E_ENABLED=");
    expect(dockerfile).toContain("ENV E2E_ENABLED=${E2E_ENABLED}");
  });
});

describe("e2eEnabled", () => {
  it('is off unless the flag is the literal "true"', () => {
    expect(e2eEnabled({})).toBe(false);
    expect(e2eEnabled({ E2E_ENABLED: undefined })).toBe(false);
    expect(e2eEnabled({ E2E_ENABLED: "" })).toBe(false);
    expect(e2eEnabled({ E2E_ENABLED: "false" })).toBe(false);
    // Truthy-looking values are NOT accepted: the flag opens a
    // session-minting surface, so it takes an exact opt-in.
    expect(e2eEnabled({ E2E_ENABLED: "1" })).toBe(false);
    expect(e2eEnabled({ E2E_ENABLED: "TRUE" })).toBe(false);
  });

  it("is on for an explicit opt-in", () => {
    expect(e2eEnabled({ E2E_ENABLED: "true" })).toBe(true);
  });
});

describe("e2eSeedSecret", () => {
  it("returns the secret only when both locks are open", () => {
    expect(
      e2eSeedSecret({ E2E_ENABLED: "true", E2E_SEED_SECRET: SECRET }),
    ).toBe(SECRET);
  });

  it("withholds the secret when the surface is disabled", () => {
    // The production case: the secret leaked into the deploy, but the
    // master switch is off, so the capability still does not exist.
    expect(e2eSeedSecret({ E2E_SEED_SECRET: SECRET })).toBeNull();
    expect(
      e2eSeedSecret({ E2E_ENABLED: "false", E2E_SEED_SECRET: SECRET }),
    ).toBeNull();
  });

  it("withholds a missing or too-short secret", () => {
    expect(e2eSeedSecret({ E2E_ENABLED: "true" })).toBeNull();
    expect(
      e2eSeedSecret({ E2E_ENABLED: "true", E2E_SEED_SECRET: "" }),
    ).toBeNull();
    expect(
      e2eSeedSecret({
        E2E_ENABLED: "true",
        E2E_SEED_SECRET: "x".repeat(E2E_MIN_SECRET_LENGTH - 1),
      }),
    ).toBeNull();
  });
});
