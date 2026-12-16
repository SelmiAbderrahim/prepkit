import type { Locale } from "@/lib/i18n/config";

/**
 * Prompt 71 P2.3: locale formatting for operator facts. Pure and
 * dependency-free so the legal renderer and its tests share it.
 */

/**
 * Share capital from integer minor units of an ISO 4217 currency, formatted
 * for the locale. A whole amount shows no decimals (40 000 TND, not
 * 40 000,000 TND); a fractional one keeps the currency's own precision.
 * Anything that is not a non-negative integer string or a known currency
 * yields `null`, and the page leaves the row out.
 */
export function formatShareCapital(
  minorUnits: string | null,
  currency: string | null,
  locale: Locale,
): string | null {
  if (!minorUnits || !currency) return null;
  if (!/^\d{1,15}$/.test(minorUnits) || !/^[A-Z]{3}$/.test(currency)) {
    return null;
  }
  let digits: number;
  try {
    digits =
      new Intl.NumberFormat("en", {
        style: "currency",
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return null;
  }
  const minor = Number(minorUnits);
  const scale = 10 ** digits;
  const whole = minor % scale === 0;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: whole ? 0 : digits,
    maximumFractionDigits: whole ? 0 : digits,
  }).format(minor / scale);
}

/** The localized name of an ISO 3166-1 alpha-2 country, or `null`. */
export function countryDisplayName(
  code: string | null,
  locale: Locale,
): string | null {
  if (!code || !/^[A-Z]{2}$/.test(code)) return null;
  try {
    const name = new Intl.DisplayNames([locale], { type: "region" }).of(code);
    return name && name !== code ? name : null;
  } catch {
    return null;
  }
}
