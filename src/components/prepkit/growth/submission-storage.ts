"use client";

import { type Locale, prefixLocale } from "@/lib/i18n/config";

/**
 * Private submission status links saved on this device (prompt 41). The
 * token is the only way to read a submission's status, so it stays in the
 * browser and in the URL fragment; it is never sent to analytics.
 */

export type SavedSubmission = {
  token: string;
  title: string;
  createdAt: string;
};

export const SAVED_SUBMISSIONS_KEY = "prepkit:submissions:v1";
const MAX_SAVED = 20;

export function statusHref(locale: Locale, token: string): string {
  return `${prefixLocale("/submit/status", locale)}#token=${encodeURIComponent(token)}`;
}

export function savedSubmissions(): SavedSubmission[] {
  try {
    const raw = window.localStorage.getItem(SAVED_SUBMISSIONS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed)
      ? parsed
          .filter(
            (item): item is SavedSubmission =>
              typeof item?.token === "string" &&
              typeof item?.title === "string" &&
              typeof item?.createdAt === "string",
          )
          .slice(0, MAX_SAVED)
      : [];
  } catch {
    return [];
  }
}

function write(items: SavedSubmission[]) {
  try {
    window.localStorage.setItem(
      SAVED_SUBMISSIONS_KEY,
      JSON.stringify(items.slice(0, MAX_SAVED)),
    );
  } catch {
    // Storage refused; the status link on screen still works.
  }
}

export function rememberSubmission(item: SavedSubmission) {
  write([
    item,
    ...savedSubmissions().filter((saved) => saved.token !== item.token),
  ]);
}

export function forgetSubmission(token: string) {
  write(savedSubmissions().filter((saved) => saved.token !== token));
}
