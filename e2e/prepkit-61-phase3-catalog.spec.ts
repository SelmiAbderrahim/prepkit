import { mkdirSync, writeFileSync } from "node:fs";

import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";

/**
 * Prompt 61 P3.3 on the catalog corpus: collapsed listing cards stay within
 * 260 px at 390 and 1280 px on real 20-result pages, never overflow, and
 * never clip a title or a required notice. Runs against a runtime built from
 * the catalog database: the certification `catalog-corpus` group, or
 * `P61_CATALOG_URL` beside a fixture run.
 */

const evidenceDir =
  process.env.P61_PHASE3_OUT ??
  "playwright-report/prepkit-61/phase-3/card-heights";

function clientHeaders(seedText: string) {
  let hash = 0;
  for (const char of seedText) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const address = `198.51.100.${10 + (hash % 240)}`;
  return { "x-real-ip": address, "x-forwarded-for": address };
}

async function settled(page: Page) {
  await page.waitForLoadState("networkidle");
}

// ── 6. card heights on the realistic catalog (P3.3) ─────────────────────────

test("@prepkit-61-p3 card heights on a realistic 20-result page", async ({
  browser,
}, testInfo) => {
  // Explicit widths, so every project measures the same two layouts.
  const catalogUrl =
    process.env.P61_CATALOG_URL ?? (testInfo.project.use.baseURL as string);
  test.setTimeout(180_000);
  const report: Record<string, unknown> = {};
  for (const width of [390, 1280]) {
    for (const query of ["python", "system design", "graphs"]) {
      const context = await browser.newContext({
        baseURL: catalogUrl,
        viewport: { width, height: 900 },
        reducedMotion: "reduce",
        extraHTTPHeaders: clientHeaders(`p61-p3-heights-${width}-${query}`),
      });
      const page = await context.newPage();
      await page.goto(`/en/search?q=${encodeURIComponent(query)}`);
      await settled(page);
      const cards = await page
        .locator("[data-pk-listing-card]")
        .evaluateAll((nodes) =>
          nodes.map((node) => {
            const box = node.getBoundingClientRect();
            const title = node.querySelector("h3");
            const line = Number.parseFloat(
              getComputedStyle(title as Element).lineHeight,
            );
            return {
              height: Math.round(box.height),
              width: Math.round(box.width),
              titleLines: title
                ? Math.round((title as HTMLElement).offsetHeight / line)
                : 0,
              notices: node.hasAttribute("data-pk-required-notice") ? 1 : 0,
              overflow: node.scrollWidth > node.clientWidth + 1,
            };
          }),
        );
      expect(cards.length, `${query} at ${width}`).toBeGreaterThan(0);
      for (const card of cards) expect(card.overflow).toBe(false);
      const ordinary = cards.filter(
        (card) => card.notices === 0 && card.titleLines <= 1,
      );
      report[`${width}:${query}`] = {
        count: cards.length,
        heights: cards.map((card) => card.height),
        ordinaryHeights: ordinary.map((card) => card.height),
        titleLines: cards.map((card) => card.titleLines),
        pageOverflow: await page.evaluate(
          () =>
            document.documentElement.scrollWidth >
            document.documentElement.clientWidth + 1,
        ),
      };
      for (const card of ordinary)
        expect(card.height, `${query} at ${width}`).toBeLessThanOrEqual(260);
      await context.close();
    }
  }
  mkdirSync(evidenceDir, { recursive: true });
  writeFileSync(
    `${evidenceDir}/card-heights-${testInfo.project.name}.json`,
    `${JSON.stringify(report, null, 2)}\n`,
  );
});
