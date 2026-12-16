export interface ListingFilters {
  orgId: string;
  search?: string;
  tags?: string[];
  sort?: string; // "title", "-title", "created_at" or "-created_at"
  limit?: number; // already validated as a positive integer
}

export interface SqlQuery {
  text: string;
  values: unknown[];
}

const SORTABLE = ["title", "created_at"];
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

/**
 * Build the parameterized query behind GET /listings.
 * Request values only ever reach SQL through $n placeholders.
 */
export function buildListingQuery(filters: ListingFilters): SqlQuery {
  const values: unknown[] = [filters.orgId];
  const where = ["org_id = $1", "deleted_at IS NULL"];

  if (filters.search) {
    // Backslash is PostgreSQL's default LIKE escape character.
    values.push(`%${filters.search.replace(/[\\%_]/g, "\\$&")}%`);
    where.push(`title ILIKE $${values.length}`);
  }

  if (filters.tags?.length) {
    values.push(filters.tags);
    where.push(`tags @> $${values.length}::text[]`);
  }

  const requested = filters.sort ?? "-created_at";
  const column = requested.replace(/^-/, "");
  const known = SORTABLE.includes(column);
  const orderBy = known ? column : "created_at";
  const direction = !known || requested.startsWith("-") ? "DESC" : "ASC";

  values.push(Math.min(filters.limit ?? DEFAULT_LIMIT, MAX_LIMIT));

  return {
    text:
      "SELECT id, title, tags, created_at FROM listings " +
      `WHERE ${where.join(" AND ")} ` +
      `ORDER BY ${orderBy} ${direction}, id ${direction} ` +
      `LIMIT $${values.length}`,
    values,
  };
}
