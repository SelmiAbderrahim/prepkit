import { describe, expect, it } from "vitest";

import {
  PRODUCTION_REQUIRED_ENV,
  assertProductionEnv,
  productionDeployProblems,
} from "./env";
import {
  OPERATOR_ENV_FIELDS,
  OPTIONAL_OPERATOR_ENV_FIELDS,
  REQUIRED_OPERATOR_ENV_FIELDS,
} from "./prepkit/operator-fields";

/**
 * `assertProductionEnv` is exercised as a pure function over an env record,
 * NOT by re-importing the module with a mutated `process.env`. Two reasons:
 *
 *   - `createEnv` snapshots `process.env` at first import, so a re-import
 *     under vitest's module cache would assert against the wrong values.
 *   - the vitest process itself sets `SKIP_ENV_VALIDATION=true` (see
 *     `vitest.config.ts`), which is exactly the escape hatch under test.
 *
 * The `isServer` argument is passed explicitly because the suite runs in
 * jsdom, where `window` exists and the default would short-circuit every
 * case into the client branch.
 */

/** A production env with every required secret present and plausible. */
function validProductionEnv(): Record<string, string | undefined> {
  const source: Record<string, string | undefined> = {
    NODE_ENV: "production",
  };
  for (const key of PRODUCTION_REQUIRED_ENV) {
    source[key] = `value-for-${key}`;
  }
  return source;
}

describe("assertProductionEnv", () => {
  it("passes when every required secret is present", () => {
    expect(() => assertProductionEnv(validProductionEnv(), true)).not.toThrow();
  });

  it.each(PRODUCTION_REQUIRED_ENV)("throws when %s is missing", (key) => {
    const source = validProductionEnv();
    source[key] = undefined;
    expect(() => assertProductionEnv(source, true)).toThrow(key);
  });

  it("treats a whitespace-only secret as missing", () => {
    const source = validProductionEnv();
    source.RESEND_FROM_EMAIL = "   ";
    expect(() => assertProductionEnv(source, true)).toThrow();
  });

  it("lists every missing secret in one error, not just the first", () => {
    const source = validProductionEnv();
    source.RESEND_FROM_EMAIL = undefined;
    source.RESEND_API_KEY = undefined;
    let message = "";
    try {
      assertProductionEnv(source, true);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain("RESEND_FROM_EMAIL");
    expect(message).toContain("RESEND_API_KEY");
  });

  it('rejects RATE_LIMIT_DISABLED="true" in production', () => {
    const source = validProductionEnv();
    source.RATE_LIMIT_DISABLED = "true";
    expect(() => assertProductionEnv(source, true)).toThrow(
      /RATE_LIMIT_DISABLED/,
    );
  });

  it('allows RATE_LIMIT_DISABLED="false" in production', () => {
    const source = validProductionEnv();
    source.RATE_LIMIT_DISABLED = "false";
    expect(() => assertProductionEnv(source, true)).not.toThrow();
  });

  it("ignores a non-production NODE_ENV, secrets or not", () => {
    for (const nodeEnv of ["development", "test", undefined]) {
      expect(() =>
        assertProductionEnv(
          { NODE_ENV: nodeEnv, RATE_LIMIT_DISABLED: "true" },
          true,
        ),
      ).not.toThrow();
    }
  });

  it("stands down when SKIP_ENV_VALIDATION is set", () => {
    expect(() =>
      assertProductionEnv(
        { NODE_ENV: "production", SKIP_ENV_VALIDATION: "true" },
        true,
      ),
    ).not.toThrow();
  });

  it("stands down in CI without a database", () => {
    expect(() =>
      assertProductionEnv({ NODE_ENV: "production", CI: "true" }, true),
    ).not.toThrow();
  });

  it("still enforces in CI once a database is configured", () => {
    expect(() =>
      assertProductionEnv(
        {
          NODE_ENV: "production",
          CI: "true",
          DATABASE_URL: "postgres://localhost/app",
        },
        true,
      ),
    ).toThrow(/missing required secrets/);
  });

  it("never runs in a client bundle", () => {
    // A prod client bundle sees NODE_ENV=production and no secrets at all;
    // throwing there would break every page in the browser.
    expect(() =>
      assertProductionEnv({ NODE_ENV: "production" }, false),
    ).not.toThrow();
  });

  it("keeps the required list security-critical, not merely useful", () => {
    // Availability-only vars must stay out: failing the whole deploy for
    // one optional service trades a small outage for a worse one. Guards against the list quietly becoming "every env var".
    expect(PRODUCTION_REQUIRED_ENV).not.toContain("REDIS_URL");
  });

  it("pins the required list and ignores variables it does not know", () => {
    expect(PRODUCTION_REQUIRED_ENV).toEqual([
      "RESEND_API_KEY",
      "RESEND_FROM_EMAIL",
    ]);
    // A deployed `.env` may still set variables from an older release.
    expect(() =>
      assertProductionEnv({
        ...validProductionEnv(),
        PDF_RENDER_TOKEN: "left-over-value",
        SEED_SUPERADMIN_EMAIL: "left-over-value",
        POLAR_ACCESS_TOKEN: "left-over-value",
        POSTHOG_PROJECT_ID: "left-over-value",
      }),
    ).not.toThrow();
  });
});

/** The real public deploy with every operator fact set. */
function liveDeployEnv(): Record<string, string | undefined> {
  const source = validProductionEnv();
  source.PREPKIT_DEPLOY_TARGET = "production";
  for (const key of Object.values(OPERATOR_ENV_FIELDS)) {
    source[key] = `value-for-${key}`;
  }
  return source;
}

describe("production deploy guard", () => {
  it("boots the real deploy with every operator fact", () => {
    expect(() => assertProductionEnv(liveDeployEnv(), true)).not.toThrow();
    expect(productionDeployProblems(liveDeployEnv())).toEqual([]);
  });

  it.each(Object.values(REQUIRED_OPERATOR_ENV_FIELDS))(
    "refuses the real deploy without operator fact %s (prompt 62 P0-2)",
    (key) => {
      const source = liveDeployEnv();
      source[key] = undefined;
      expect(() => assertProductionEnv(source, true)).toThrow(
        new RegExp(`missing operator legal facts: .*${key}`),
      );
    },
  );

  it("names every missing operator variable, and never a value (prompt 70 P0-1)", () => {
    const source = liveDeployEnv();
    for (const key of Object.values(OPERATOR_ENV_FIELDS)) source[key] = "";
    source.PREPKIT_SUPPORT_EMAIL = "secret-support@example.invalid";
    let message = "";
    try {
      assertProductionEnv(source, true);
    } catch (error) {
      message = (error as Error).message;
    }
    for (const key of Object.values(REQUIRED_OPERATOR_ENV_FIELDS).filter(
      (key) => key !== "PREPKIT_SUPPORT_EMAIL",
    ))
      expect(message).toContain(key);
    expect(message).not.toContain("PREPKIT_SUPPORT_EMAIL");
    // Prompt 71 P2.1: optional facts never block and are never named.
    for (const key of Object.values(OPTIONAL_OPERATOR_ENV_FIELDS))
      expect(message).not.toContain(key);
    expect(message).not.toContain("secret-support");
    expect(message).not.toContain("value-for-");
  });

  it.each(Object.values(OPTIONAL_OPERATOR_ENV_FIELDS))(
    "boots the real deploy without optional fact %s (prompt 71 P2.1)",
    (key) => {
      const source = liveDeployEnv();
      source[key] = undefined;
      expect(() => assertProductionEnv(source, true)).not.toThrow();
    },
  );

  it("boots the real deploy with only optional facts unset (prompt 71 P2.6)", () => {
    const source = liveDeployEnv();
    for (const key of Object.values(OPTIONAL_OPERATOR_ENV_FIELDS))
      source[key] = "";
    expect(productionDeployProblems(source)).toEqual([]);
  });

  it("boots the preview target with every operator fact unset (prompt 70 P0-1)", () => {
    const source = liveDeployEnv();
    source.PREPKIT_DEPLOY_TARGET = "preview";
    for (const key of Object.values(OPERATOR_ENV_FIELDS))
      source[key] = undefined;
    expect(() => assertProductionEnv(source, true)).not.toThrow();
  });
});
