import { withLatinDigits } from "./numbering";

type IntlFormats = Pick<typeof Intl, "NumberFormat" | "DateTimeFormat">;

/** A bare Arabic tag, with no `-u-` choice of its own. */
const pin = (locales: unknown) =>
  typeof locales === "string" &&
  /^ar(?:-|$)/.test(locales) &&
  !locales.includes("-u-")
    ? withLatinDigits(locales)
    : locales;

/**
 * Safari resolves `ar` to Arabic-Indic digits; the server (Node) resolves it
 * to Latin ones. Our own formatting pins them (`withLatinDigits`), but the
 * message formatter writes a plural's `#` with the bare locale, so a client
 * component hydrated with a mismatch (React error #418). In a browser that
 * differs, make the bare tag mean Latin digits for `Intl` as well. An
 * explicit numbering system still wins.
 */
export function pinLatinDigits(intl: IntlFormats = Intl): void {
  if (new intl.NumberFormat("ar").resolvedOptions().numberingSystem === "latn")
    return;
  for (const name of ["NumberFormat", "DateTimeFormat"] as const) {
    const native = intl[name] as unknown as new (...args: unknown[]) => object;
    Object.defineProperty(intl, name, {
      configurable: true,
      writable: true,
      value: new Proxy(native, {
        construct: (target, [locales, options]) =>
          new target(pin(locales), options),
        apply: (target, _self, [locales, options]) =>
          new target(pin(locales), options),
      }),
    });
  }
}
