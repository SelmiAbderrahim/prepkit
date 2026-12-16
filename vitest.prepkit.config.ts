import { defineConfig } from "vitest/config";

import manifest from "./quality/prepkit-source-manifest.json";
import baseConfig from "./vitest.config";

const baseTest = baseConfig.test ?? {};
const baseCoverage = baseTest.coverage ?? {};

const literalManifestGlobs = manifest.map((entry) =>
  entry.replace(/([*?[\]{}()!])/g, "\\$1"),
);

export default defineConfig({
  ...baseConfig,
  test: {
    ...baseTest,
    coverage: {
      ...baseCoverage,
      provider: "v8",
      reportsDirectory: "coverage/prepkit",
      reporter: ["text", "html", "json", "json-summary", "lcov"],
      include: literalManifestGlobs,
      // Fast-gate policy: the manifest gate ratchets, it is not exact-100%.
      // Chasing the last defensive branch cost hours per prompt; raise these
      // numbers instead of adding tests for unreachable arms.
      thresholds: {
        statements: 90,
        branches: 80,
        functions: 90,
        lines: 90,
      },
    },
  },
});
