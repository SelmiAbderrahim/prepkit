import { describe, expect, it } from "vitest";

import ar from "../../../messages/ar.json";
import de from "../../../messages/de.json";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";
import fr from "../../../messages/fr.json";
import ja from "../../../messages/ja.json";
import ru from "../../../messages/ru.json";
import zh from "../../../messages/zh.json";

import { locales } from "@/lib/i18n/config";
import { errorMessages } from "@/lib/i18n/errors";

type Catalog = Record<string, unknown>;

const catalogs: Record<string, Catalog> = {
  en: en as Catalog,
  es: es as Catalog,
  fr: fr as Catalog,
  de: de as Catalog,
  ar: ar as Catalog,
  ru: ru as Catalog,
  zh: zh as Catalog,
  ja: ja as Catalog,
};

function collectKeys(
  value: unknown,
  prefix = "",
  acc: Set<string> = new Set(),
) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value)) {
      const next = prefix ? `${prefix}.${k}` : k;
      collectKeys(v, next, acc);
    }
  } else {
    acc.add(prefix);
  }
  return acc;
}

/** Every `{name}` in a string, sorted — the message's interpolation contract. */
function placeholders(value: string) {
  return [...(value.match(/\{\w+\}/g) ?? [])].sort();
}

describe("messages catalog parity", () => {
  it("has a catalog for every configured locale", () => {
    for (const locale of locales) {
      expect(catalogs[locale], `missing catalog for ${locale}`).toBeDefined();
    }
    expect(Object.keys(catalogs).sort()).toEqual([...locales].sort());
  });

  const enKeys = collectKeys(en);

  for (const locale of locales) {
    if (locale === "en") continue;
    it(`${locale}.json has the same key-set as en.json`, () => {
      const localeKeys = collectKeys(catalogs[locale]);
      const missing = [...enKeys].filter((k) => !localeKeys.has(k));
      const extra = [...localeKeys].filter((k) => !enKeys.has(k));
      expect(missing, `keys missing from ${locale}.json`).toEqual([]);
      expect(extra, `extra keys in ${locale}.json not in en.json`).toEqual([]);
    });
  }

  /**
   * Structure parity is not enough on its own. A translation that keeps the
   * key but drops `{count}` renders a sentence with the number missing, and one
   * that invents a name renders the token verbatim. Both are silent to a
   * key-set diff, so pin the interpolation contract per string.
   */
  for (const locale of locales) {
    if (locale === "en") continue;
    it(`${locale}.json interpolates exactly what en.json does`, () => {
      const drift: string[] = [];
      const walk = (a: unknown, b: unknown, path: string) => {
        if (typeof a === "string") {
          if (typeof b !== "string") return;
          const [ea, eb] = [placeholders(a), placeholders(b)];
          if (ea.join(",") !== eb.join(","))
            drift.push(`${path}: [${eb}] should be [${ea}]`);
          return;
        }
        if (Array.isArray(a)) {
          if (Array.isArray(b))
            a.forEach((v, i) => walk(v, b[i], `${path}[${i}]`));
          return;
        }
        if (a && typeof a === "object" && b && typeof b === "object") {
          for (const k of Object.keys(a)) {
            if (k in b)
              walk(
                (a as Record<string, unknown>)[k],
                (b as Record<string, unknown>)[k],
                path ? `${path}.${k}` : k,
              );
          }
        }
      };
      walk(en, catalogs[locale], "");
      expect(drift, `placeholder drift in ${locale}.json`).toEqual([]);
    });
  }

  it("every backend errorMessages key has a matching errors.<key> in every catalog", () => {
    for (const errorKey of Object.keys(errorMessages)) {
      for (const locale of locales) {
        const cat = catalogs[locale];
        const errorsNs = (cat as { errors?: Record<string, string> }).errors;
        expect(
          errorsNs?.[errorKey],
          `messages/${locale}.json is missing errors.${errorKey}`,
        ).toBeTruthy();
      }
    }
  });

  it("no user-facing string in a non-English catalog is suspiciously empty", () => {
    for (const locale of locales) {
      if (locale === "en") continue;
      const stack: Array<[string, unknown]> = [["", catalogs[locale]]];
      while (stack.length) {
        const [path, node] = stack.pop()!;
        if (node && typeof node === "object" && !Array.isArray(node)) {
          for (const [k, v] of Object.entries(node)) {
            stack.push([path ? `${path}.${k}` : k, v]);
          }
        } else if (typeof node === "string") {
          expect(
            node.length,
            `${locale}: empty string at ${path}`,
          ).toBeGreaterThan(0);
        }
      }
    }
  });
});
