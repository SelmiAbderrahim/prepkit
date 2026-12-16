/**
 * Landing-page budgets, stricter than the site-wide `lighthouserc.json`:
 * LCP under 1.8 s, CLS under 0.05, TBT under 200 ms, accessibility and SEO
 * at 100. Run against an already-started production build:
 *
 *   PREPKIT_LANDING_URL=http://localhost:3146 pnpm lhci:landing
 *
 * `PREPKIT_LANDING_FORM_FACTOR=mobile` switches to the mobile emulation.
 */
const base = (
  process.env.PREPKIT_LANDING_URL ?? "http://localhost:3146"
).replace(/\/$/, "");
const mobile = process.env.PREPKIT_LANDING_FORM_FACTOR === "mobile";
const locales = (process.env.PREPKIT_LANDING_LOCALES ?? "en,ar").split(",");

module.exports = {
  ci: {
    collect: {
      url: locales.map((locale) => `${base}/${locale.trim()}`),
      numberOfRuns: Number(process.env.PREPKIT_LANDING_RUNS ?? 3),
      settings: mobile
        ? {
            formFactor: "mobile",
            screenEmulation: {
              mobile: true,
              width: 412,
              height: 823,
              deviceScaleFactor: 1.75,
              disabled: false,
            },
            throttlingMethod: "simulate",
          }
        : { preset: "desktop" },
    },
    assert: {
      assertions: {
        "categories:accessibility": ["error", { minScore: 1 }],
        "categories:seo": ["error", { minScore: 1 }],
        "categories:best-practices": ["error", { minScore: 0.9 }],
        "categories:performance": ["error", { minScore: 0.9 }],
        "largest-contentful-paint": ["error", { maxNumericValue: 1800 }],
        "cumulative-layout-shift": ["error", { maxNumericValue: 0.05 }],
        "total-blocking-time": ["error", { maxNumericValue: 200 }],
      },
    },
    upload: {
      target: "filesystem",
      outputDir: mobile ? ".lighthouse-landing-mobile" : ".lighthouse-landing",
    },
  },
};
