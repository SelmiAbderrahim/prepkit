import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";

import { parseLocale } from "@/lib/i18n/config";

import { notFoundTitle } from "./metadata";

/**
 * Prompt 70 P3-7: the metadata of every not-found boundary: one localized
 * title with the brand suffix, never indexed. (Next.js answers the status
 * code; this fixes the title and robots that came out differently per
 * boundary.)
 */
export async function notFoundMetadata(rawLocale?: string): Promise<Metadata> {
  const locale = parseLocale(rawLocale ?? (await getLocale()));
  const t = await getTranslations({ locale, namespace: "prepkit.shell" });
  return {
    title: { absolute: notFoundTitle(t("notFound.title")) },
    robots: { index: false, follow: true },
  };
}
