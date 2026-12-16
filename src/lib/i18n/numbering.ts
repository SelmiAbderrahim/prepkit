/**
 * Deterministic digits for every `Intl` formatting call.
 *
 * Node's ICU resolves `ar` to Latin (`latn`) digits, while JavaScriptCore
 * (Safari, every iPhone browser) resolves the same tag to Arabic-Indic
 * (`arab`) digits. Any server-rendered number that re-renders during
 * hydration in Safari therefore mismatches the SSR text and React throws
 * hydration error #418 on `/ar` routes.
 *
 * Pinning the numbering system through the BCP 47 `-u-nu-latn` extension
 * makes every engine agree on the digits the server rendered — which is
 * also what the committed snapshots and the PDF byte-level assertions
 * already contain — while leaving month names, separators, currency
 * symbols and their RTL placement fully localized.
 */
export function withLatinDigits(locale: string): string {
  return `${locale}-u-nu-latn`;
}
