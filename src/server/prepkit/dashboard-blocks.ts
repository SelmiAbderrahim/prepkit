import "server-only";

import { and, desc, eq, sql } from "drizzle-orm";

import { featureFlags, notificationsSendOn } from "@/lib/prepkit/features";
import type { DB } from "@/server/db/client";
import {
  companies,
  favorites,
  jobs,
  memberPreferences,
} from "@/server/db/schema";

import { dueTodaySummary } from "./drills";

/**
 * The three prompt 67 dashboard blocks, each read for the session member and
 * absent while its feature switch is off. `undefined` means "do not render";
 * an empty value means "render the empty state".
 */
export type NextInterview = {
  jobId: string;
  title: string;
  company: string | null;
  /** Calendar date (`YYYY-MM-DD`), or null when the member set none. */
  date: string | null;
};
export type DueToday = { due: number; minutes: number; open: number };
export type SavedCompany = {
  slug: string;
  name: string;
  allowsAI: "yes" | "no" | "some_rounds" | "unknown";
};
export type ValueBlocks = {
  nextInterview?: NextInterview | null;
  dueToday?: DueToday | null;
  savedCompanies?: SavedCompany[];
  /** Prompt 67 C.6: the alert setting for every saved company. */
  companyAlerts?: "off" | "each" | "weekly";
};

export const SAVED_COMPANY_BLOCK_LIMIT = 5;

/** The job with the nearest coming interview, else the newest job. */
async function nextInterview(
  db: DB,
  userId: string,
): Promise<NextInterview | null> {
  const today = new Date().toISOString().slice(0, 10);
  const [row] = await db
    .select({
      jobId: jobs.id,
      title: jobs.title,
      company: jobs.companyName,
      date: jobs.interviewDate,
    })
    .from(jobs)
    .where(eq(jobs.userId, userId))
    .orderBy(
      sql`case when ${jobs.interviewDate} >= ${today} then 0 else 1 end`,
      sql`${jobs.interviewDate} asc nulls last`,
      desc(jobs.createdAt),
    )
    .limit(1);
  return row ?? null;
}

async function savedCompanies(db: DB, userId: string): Promise<SavedCompany[]> {
  return db
    .select({
      slug: companies.slug,
      name: companies.name,
      allowsAI: companies.allowsAI,
    })
    .from(favorites)
    .innerJoin(companies, eq(companies.id, favorites.targetId))
    .where(
      and(
        eq(favorites.userId, userId),
        eq(favorites.targetType, "company"),
        eq(companies.status, "approved"),
      ),
    )
    .orderBy(desc(favorites.createdAt), companies.name)
    .limit(SAVED_COMPANY_BLOCK_LIMIT);
}

async function companyAlertSetting(db: DB, userId: string) {
  const [row] = await db
    .select({ setting: memberPreferences.policyAlerts })
    .from(memberPreferences)
    .where(eq(memberPreferences.userId, userId))
    .limit(1);
  return row?.setting ?? "off";
}

export async function valueBlocks(
  db: DB,
  userId: string,
): Promise<ValueBlocks> {
  const flags = featureFlags();
  return {
    ...(flags.targetedPrep
      ? { nextInterview: await nextInterview(db, userId) }
      : {}),
    ...(flags.weaknessLoop
      ? { dueToday: await dueTodaySummary(db, userId) }
      : {}),
    ...(flags.changeAlerts
      ? {
          savedCompanies: await savedCompanies(db, userId),
          // The alert line promises emails, so it waits until they are sent.
          ...(notificationsSendOn()
            ? { companyAlerts: await companyAlertSetting(db, userId) }
            : {}),
        }
      : {}),
  };
}
