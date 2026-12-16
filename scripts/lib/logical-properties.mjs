/**
 * Prompt 70 P3-1: physical left/right Tailwind utilities break Arabic (RTL).
 * PrepKit code uses logical ones (ms/me, ps/pe, start/end, text-start/end,
 * border-s/e, rounded-s/e). A deliberate `rtl:` or `ltr:` variant is allowed.
 */
const VALUE = String.raw`(?:\d+(?:\.\d+)?|px|auto|full|1\/2|1\/3|2\/3|1\/4|3\/4|\[[^\]\s]+\]|pk(?:-[a-z0-9]+)*|none|sm|md|lg|xl|2xl|3xl)`;
const PHYSICAL = new RegExp(
  String.raw`(?<![\w-]|(?:rtl|ltr):)-?(` +
    [
      String.raw`(?:scroll-)?[mp][lr]-${VALUE}`,
      String.raw`(?:left|right)-${VALUE}`,
      String.raw`border-[lr](?:-${VALUE}|-pk(?:-[a-z0-9]+)*)?`,
      String.raw`rounded-(?:[lr]|[tb][lr])(?:-${VALUE})?`,
      String.raw`text-(?:left|right)`,
      String.raw`float-(?:left|right)`,
      String.raw`clear-(?:left|right)`,
      String.raw`origin-(?:top-|bottom-)?(?:left|right)`,
    ].join("|") +
    String.raw`)(?![\w/-])`,
  "g",
);

/** Removes comments so prose such as "left to right" is not flagged. */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
}

/** `[{ line, token }]` for each physical utility in one file's text. */
export function physicalUtilities(source) {
  const found = [];
  const lines = stripComments(source).split("\n");
  lines.forEach((text, index) => {
    for (const match of text.matchAll(PHYSICAL))
      found.push({ line: index + 1, token: match[1] });
  });
  return found;
}
