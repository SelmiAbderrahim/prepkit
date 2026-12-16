/**
 * Call-site lock: a page that declares `openGraph` must own an OG image file.
 *
 * Next does NOT deep-merge `openGraph`. A page whose `generateMetadata`
 * returns `openGraph: { title, description }` replaces the parent's object —
 * and, unlike a page that declares no `openGraph` at all, it does not pick up
 * an `opengraph-image.tsx` from an ANCESTOR segment. Only a file in the page's
 * own directory fills the gap.
 *
 * That is how the locale root shipped with no `og:image` at all: the home
 * page declared `openGraph` for its localized title, and the card living one
 * segment up at `[locale]/` silently stopped applying. Nothing failed — the
 * meta tag was simply absent, which is invisible until a link is shared.
 *
 * The rule enforced here: declare `openGraph` ⇒ ship `opengraph-image.tsx`
 * next to the page. (Not declaring it is also fine — inheritance works then.)
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

const APP_DIR = join(process.cwd(), "src/app");

function pageFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...pageFiles(full));
    else if (entry.name === "page.tsx") out.push(full);
  }
  return out;
}

const pages = pageFiles(APP_DIR);

describe("pages that declare openGraph own their card", () => {
  it("finds pages to check (guards against a vacuous pass)", () => {
    expect(pages.length).toBeGreaterThan(5);
  });

  it.each(pages.map((p) => p.replace(`${process.cwd()}/`, "")))(
    "%s",
    (relative) => {
      const source = readFileSync(join(process.cwd(), relative), "utf8");
      if (!/\bopenGraph\s*:/.test(source)) return; // inherits — fine
      const sibling = join(
        dirname(join(process.cwd(), relative)),
        "opengraph-image.tsx",
      );
      expect(
        existsSync(sibling),
        `${relative} declares openGraph but has no opengraph-image.tsx beside it, so the route ships no og:image — either add the card or drop the openGraph block and inherit the parent's`,
      ).toBe(true);
    },
  );
});
