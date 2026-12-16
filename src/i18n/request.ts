import { type Locale, defaultLocale, isLocale } from "@/lib/i18n/config";
import {
  messageErrorHandlers,
  strictMessagesEnabled,
} from "@/lib/i18n/message-errors";
import { getRequestConfig } from "next-intl/server";

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale: Locale =
    typeof requested === "string" && isLocale(requested)
      ? (requested as Locale)
      : defaultLocale;

  const messages = (await import(`../../messages/${locale}.json`)).default;
  // Prompt 70 P0-3: a production fallback reads the English catalog text.
  const english =
    locale === "en"
      ? messages
      : (await import("../../messages/en.json")).default;
  const lookup = (path: string) => {
    const value = path
      .split(".")
      .reduce<unknown>(
        (node, part) =>
          node && typeof node === "object"
            ? (node as Record<string, unknown>)[part]
            : undefined,
        english,
      );
    return typeof value === "string" ? value : undefined;
  };
  return {
    locale,
    messages,
    // Tests and CI fail on a missing key; production renders a fallback.
    ...messageErrorHandlers(strictMessagesEnabled(), { lookup }),
  };
});
