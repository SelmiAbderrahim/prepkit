export interface Page<T> {
  items: T[];
  page: number;
  totalPages: number;
  hasNext: boolean;
}

/**
 * Return one page of a listing. Pages are 1-based: a page past the end
 * is clamped to the last page, and a page below 1 becomes page 1.
 */
export function paginate<T>(
  items: readonly T[],
  page: number,
  pageSize: number,
): Page<T> {
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new RangeError("pageSize must be a positive integer");
  }

  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const requested = Number.isFinite(page) ? Math.floor(page) : 1;
  const current = Math.min(Math.max(requested, 1), totalPages);

  const start = (current - 1) * pageSize;
  const end = start + pageSize;

  return {
    items: items.slice(start, end),
    page: current,
    totalPages,
    hasNext: current < totalPages,
  };
}
