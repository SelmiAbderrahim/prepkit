/**
 * Member area vocabulary (prompt 37): account inputs and the small pure
 * helpers the member pages share. Nothing here decides access.
 */

import { z } from "zod";

import { type Locale, isLocale } from "@/lib/i18n/config";

export const ACCOUNT_NAME_MAX_LENGTH = 80;
export const DASHBOARD_RECENT_LIMIT = 5;
export const SAVED_PAGE_SIZE = 24;
export const ACCOUNT_EXPORT_FORMAT = "prepkit-account-export";
export const ACCOUNT_EXPORT_VERSION = 1;

const requestId = z.string().trim().min(8).max(120);

export const accountProfileInput = z
  .object({
    name: z.string().trim().max(ACCOUNT_NAME_MAX_LENGTH),
    requestId,
  })
  .strict();

export const accountPreferencesInput = z
  .object({
    locale: z
      .string()
      .refine((value): value is Locale => isLocale(value))
      .nullable(),
    newsletterOptIn: z.boolean(),
    submissionEmails: z.boolean(),
    requestId,
  })
  .strict();

/**
 * Prompt 62 P1-1: the header language menu changes only the language and
 * keeps every other preference. `null` means "use the browser language".
 */
export const accountLocaleInput = z
  .object({
    locale: z
      .string()
      .refine((value): value is Locale => isLocale(value))
      .nullable(),
    requestId,
  })
  .strict();

export const accountExportInput = z.object({ requestId }).strict();

export const accountDeleteInput = z
  .object({
    confirmEmail: z.string().trim().min(1).max(320),
    requestId,
  })
  .strict();

export type AccountPreferences = {
  locale: Locale | null;
  newsletterOptIn: boolean;
  newsletterConsentAt: string | null;
  submissionEmails: boolean;
};

export const DEFAULT_ACCOUNT_PREFERENCES: AccountPreferences = {
  locale: null,
  newsletterOptIn: false,
  newsletterConsentAt: null,
  submissionEmails: true,
};

/** Deleting needs the account email typed exactly, ignoring case and spaces. */
export function matchesAccountEmail(typed: string, email: string): boolean {
  const normalized = email.trim().toLowerCase();
  return normalized.length > 0 && typed.trim().toLowerCase() === normalized;
}

/** Parse a date only when it is a real instant; bad data renders no row. */
export function validIsoDate(value: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export type ContinueTarget =
  | {
      kind: "session";
      id: string;
      status: "active" | "completed";
      mode: string;
      question: { slug: string; title: string } | null;
      at: string;
    }
  | {
      kind: "roadmap";
      slug: string;
      title: string;
      completed: number;
      total: number;
      at: string;
    };

/**
 * Prompt 61 P4.6: the one thing to pick up on Overview. The newest of the
 * member's latest practice session (active to resume, completed to review;
 * abandoned sessions are skipped) and their most recently touched roadmap
 * that is still listed and not finished. Deleted sessions never reach this
 * input and retired roadmaps are `available: false`, so neither can be
 * offered.
 */
export function pickContinueTarget(input: {
  interviews: readonly {
    id: string;
    mode: string;
    status: "active" | "completed" | "abandoned";
    startedAt: string;
    endedAt: string | null;
    question: { slug: string; title: string } | null;
  }[];
  progress: readonly {
    available: boolean;
    slug: string | null;
    title: string | null;
    completed: number;
    total: number;
    updatedAt: string;
  }[];
}): ContinueTarget | null {
  const session = input.interviews.find(
    (item) => item.status === "active" || item.status === "completed",
  );
  const roadmap = input.progress.find(
    (row) =>
      row.available && row.slug && row.title && row.completed < row.total,
  );
  const candidates: ContinueTarget[] = [];
  if (
    session &&
    (session.status === "active" || session.status === "completed")
  )
    candidates.push({
      kind: "session",
      id: session.id,
      status: session.status,
      mode: session.mode,
      question: session.question,
      at: session.endedAt ?? session.startedAt,
    });
  if (roadmap?.slug && roadmap.title)
    candidates.push({
      kind: "roadmap",
      slug: roadmap.slug,
      title: roadmap.title,
      completed: roadmap.completed,
      total: roadmap.total,
      at: roadmap.updatedAt,
    });
  return (
    candidates
      .filter((item) => !Number.isNaN(Date.parse(item.at)))
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] ?? null
  );
}
