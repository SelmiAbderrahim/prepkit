/**
 * Mobile Lighthouse run: the second half of `pnpm lhci`.
 *
 * WHY A SECOND CONFIG: `lighthouserc.json` pins `preset: "desktop"`, and a
 * single lhci config can only describe one form factor. Desktop numbers on a
 * fast connection hid the surface most of our traffic actually uses: the
 * default Lighthouse form factor is a mid-tier phone on throttled 4G, where
 * LCP and TBT are several times higher.
 *
 * The URL list is inherited from the desktop config on purpose: the
 * route coverage is one list, in one place. Only the form factor, the run
 * count and the assertion severities differ here.
 */

const desktop = require("./lighthouserc.json");

/** Same metric budgets as desktop, enforced on mobile. */
const MOBILE_METRIC_BUDGETS = {
  "first-contentful-paint": ["error", { maxNumericValue: 1800 }],
  "largest-contentful-paint": ["error", { maxNumericValue: 2500 }],
  "cumulative-layout-shift": ["error", { maxNumericValue: 0.1 }],
  "total-blocking-time": ["error", { maxNumericValue: 200 }],
  interactive: ["error", { maxNumericValue: 3500 }],
};

module.exports = {
  ci: {
    collect: {
      startServerCommand: desktop.ci.collect.startServerCommand,
      url: desktop.ci.collect.url,
      puppeteerScript: desktop.ci.collect.puppeteerScript,
      puppeteerLaunchOptions: desktop.ci.collect.puppeteerLaunchOptions,
      // Mobile runs are ~3x slower than desktop; 2 runs still median out the
      // noisiest single-run outliers without tripling CI wall-clock.
      numberOfRuns: 2,
      settings: {
        // Same reason as the desktop config: the UA must carry the
        // `Chrome-Lighthouse` token or Next streams metadata into the body
        // and every SEO score drops ~4 points for a reason no crawler sees.
        emulatedUserAgent:
          "Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Mobile Safari/537.36 Chrome-Lighthouse",
        // No `preset`: Lighthouse's default form factor IS mobile
        // (moto-g-class emulation + 4G throttling). Naming it explicitly
        // documents that this is a choice, not an omission.
        formFactor: "mobile",
        screenEmulation: {
          mobile: true,
          width: 412,
          height: 823,
          deviceScaleFactor: 1.75,
          disabled: false,
        },
      },
    },
    assert: {
      assertMatrix: desktop.ci.assert.assertMatrix.map((entry) => ({
        ...entry,
        assertions: {
          ...entry.assertions,
          ...MOBILE_METRIC_BUDGETS,
        },
      })),
    },
    upload: {
      target: "filesystem",
      outputDir: ".lighthouse-mobile",
    },
  },
};
