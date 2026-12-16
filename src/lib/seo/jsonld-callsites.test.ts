/**
 * Call-site lock: JSON-LD URLs must be locale-prefixed AT THE CALL SITE.
 *
 * `breadcrumbJsonLd` / `softwareApplicationJsonLd` take a
 * path and prepend the canonical host — deliberately, so the builder cannot
 * guess a locale. That puts the whole burden on callers, and a bare
 * `url: "/states/ca"` type-checks, renders, and ships breadcrumbs pointing at
 * a 308 redirect on 7 of 8 locales. Nothing else in the toolchain catches it,
 * so the repo is grepped here.
 *
 * A new page that builds its path some other way (a helper, a constant) will
 * fail this test — that is intended. Route it through `prefixLocale` or
 * extend the allow-list in `PREFIX_HELPERS` with the reason.
 */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Builders whose `url:` / `path:` arguments are locale-prefixed paths. */
const BUILDERS = [
  "breadcrumbJsonLd",
  "softwareApplicationJsonLd",
  "itemListJsonLd",
  "webPageJsonLd",
];

/** The only accepted way to produce those paths. */
const PREFIX_HELPERS = ["prefixLocale("];

const SOURCE_DIRS = ["src/app", "src/components/prepkit/legal"].map((dir) =>
  join(process.cwd(), dir),
);

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (/\.tsx?$/.test(entry.name) && !/\.(test|spec)\./.test(entry.name))
      out.push(full);
  }
  return out;
}

/** Text of the balanced `(...)` argument list starting at `open`. */
function callArgs(source: string, open: number): string {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "(") depth++;
    else if (source[i] === ")") {
      depth--;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  return source.slice(open + 1);
}

type CallSite = { file: string; builder: string; args: string };

function callSites(): CallSite[] {
  const found: CallSite[] = [];
  for (const file of SOURCE_DIRS.flatMap(sourceFiles)) {
    const source = readFileSync(file, "utf8");
    for (const builder of BUILDERS) {
      let from = 0;
      while (true) {
        const at = source.indexOf(`${builder}(`, from);
        if (at === -1) break;
        found.push({
          file: file.replace(`${process.cwd()}/`, ""),
          builder,
          args: callArgs(source, at + builder.length),
        });
        from = at + builder.length;
      }
    }
  }
  return found;
}

describe("JSON-LD call sites pass locale-prefixed paths", () => {
  const sites = callSites();

  it("finds the call sites at all (guards against a vacuous pass)", () => {
    // If a refactor moves these builders behind a wrapper, this test stops
    // proving anything — fail loudly instead of going quietly green.
    expect(sites.length).toBeGreaterThanOrEqual(5);
    expect(new Set(sites.map((s) => s.builder))).toEqual(new Set(BUILDERS));
  });

  it.each(BUILDERS)(
    "%s: every url/path argument uses prefixLocale",
    (builder) => {
      for (const site of sites.filter((s) => s.builder === builder)) {
        // Collapse whitespace so a wrapped argument reads as one line.
        const args = site.args.replace(/\s+/g, " ");
        const declared = args.match(/\b(?:url|path):/g) ?? [];
        const prefixed =
          args.match(
            new RegExp(
              `\\b(?:url|path):\\s*(?:${PREFIX_HELPERS.map((h) =>
                h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
              ).join("|")})`,
              "g",
            ),
          ) ?? [];
        expect(
          prefixed.length,
          `${site.file}: ${declared.length} url/path argument(s) to ${builder}, ` +
            `${prefixed.length} of them via prefixLocale`,
        ).toBe(declared.length);
      }
    },
  );

  it("no call site hardcodes a locale segment", () => {
    for (const site of sites) {
      expect(
        /["'`]\/(?:en|es|fr|de|ar|ru|zh|ja)\//.test(site.args),
        `${site.file}: hardcoded locale in a ${site.builder} URL`,
      ).toBe(false);
    }
  });
});
