import type { Locale } from "@/lib/i18n/config";
import {
  categories,
  difficultyLevels,
  languages,
  licenses,
  listingTypes,
  roles,
  sourceRepositories,
  topics,
} from "@/server/db/schema";
import { asc } from "drizzle-orm";
import ar from "../../../../messages/ar.json";
import de from "../../../../messages/de.json";
import en from "../../../../messages/en.json";
import es from "../../../../messages/es.json";
import fr from "../../../../messages/fr.json";
import ja from "../../../../messages/ja.json";
import ru from "../../../../messages/ru.json";
import zh from "../../../../messages/zh.json";
import { createTRPCRouter, publicProcedure } from "../init";

const ordered = <T extends { sortOrder: unknown }>(table: T) =>
  asc(table.sortOrder as never);

const catalogs: Record<Locale, unknown> = { en, es, fr, de, ar, ru, zh, ja };

export function resolveRegistryLabel(locale: Locale, key: string): string {
  let value: unknown = catalogs[locale];
  for (const segment of key.split(".")) {
    value =
      value && typeof value === "object"
        ? (value as Record<string, unknown>)[segment]
        : undefined;
  }
  if (typeof value !== "string") {
    throw new Error(`Missing registry translation: ${locale}.${key}`);
  }
  return value;
}

const localizeNamedRows = <
  T extends { nameKey: string; descriptionKey?: string | null },
>(
  rows: T[],
  locale: Locale,
) =>
  rows.map((row) => ({
    ...row,
    displayName: resolveRegistryLabel(locale, row.nameKey),
    ...(row.descriptionKey
      ? {
          displayDescription: resolveRegistryLabel(locale, row.descriptionKey),
        }
      : {}),
  }));

const namedRegistryQuery = <T extends { sortOrder: unknown }>(table: T) =>
  publicProcedure.query(async ({ ctx }) =>
    localizeNamedRows(
      await ctx.db
        .select()
        .from(table as never)
        .orderBy(ordered(table)),
      ctx.locale,
    ),
  );

export const registriesRouter = createTRPCRouter({
  categories: namedRegistryQuery(categories),
  topics: namedRegistryQuery(topics),
  roles: namedRegistryQuery(roles),
  languages: namedRegistryQuery(languages),
  difficultyLevels: namedRegistryQuery(difficultyLevels),
  listingTypes: namedRegistryQuery(listingTypes),
  licenses: publicProcedure.query(({ ctx }) =>
    ctx.db.select().from(licenses).orderBy(asc(licenses.id)),
  ),
  sourceRepositories: publicProcedure.query(({ ctx }) =>
    ctx.db
      .select()
      .from(sourceRepositories)
      .orderBy(asc(sourceRepositories.id)),
  ),
});
