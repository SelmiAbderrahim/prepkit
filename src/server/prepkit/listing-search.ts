import "server-only";

import { type SQL, sql } from "drizzle-orm";
import { z } from "zod";

import {
  LISTING_FACET_KEYS,
  type ListingFacetKey,
  type ListingSearch,
  SEARCH_MAX_PAGE,
} from "@/lib/prepkit/listings";
import {
  type QueryAnalysis,
  analyzeSearchQuery,
  normalizeSearchText,
} from "@/lib/prepkit/search-synonyms";
import { cached, hashInput } from "@/lib/redis-cache";
import type { DB } from "@/server/db/client";
import { ListingError } from "./listings";

const cursorSchema = z
  .object({
    v: z.literal(1),
    revision: z.string().regex(/^\d+$/),
    filter: z.string(),
    score: z.number().finite(),
    featured: z.boolean(),
    upvotes: z.number().int().nonnegative(),
    createdAt: z.string().datetime({ offset: true }),
    sortAt: z.string().datetime({ offset: true }).optional(),
    id: z.string().uuid(),
  })
  .strict();
/** Prompt 61: sorts without a keyset carry a bounded offset instead. */
const offsetCursorSchema = z
  .object({
    v: z.literal(2),
    revision: z.string().regex(/^\d+$/),
    filter: z.string(),
    offset: z
      .number()
      .int()
      .min(0)
      .max(SEARCH_MAX_PAGE * 100),
  })
  .strict();
/** A featured placement stops ranking first once its end date passes. */
const featuredNow = sql`(l.featured and (l.promotion_ends_at is null or l.promotion_ends_at > now()))`;
/** Prompt 60: editorial is public only while bound to the current source record. */
const currentEditorialSql = sql`l.editorial is not null and l.editorial->>'sourceContentHash' = l.attribution->>'contentHash'`;
const projection = sql`jsonb_build_object(
  'id', l.id, 'slug', l.slug, 'title', l.title, 'description', l.description, 'url', l.url,
  'publisher', l.publisher, 'type', l.type, 'difficulty', l.difficulty, 'priceModel', l.price_model,
  'priceMinor', l.price_minor, 'currency', l.currency, 'featured', ${featuredNow},
  'sponsored', l.sponsored, 'disclosure', l.disclosure, 'promotionEndsAt', l.promotion_ends_at,
  'upvotes', l.upvotes,
  'sourceRepo', l.source_repo, 'sourceCommit', l.source_commit, 'license', l.license,
  'lastSynced', l.last_synced, 'attribution', l.attribution, 'contentMode', l.content_mode,
  'createdAt', l.created_at, 'updatedAt', l.updated_at,
  'reviewedAt', (select max(e.created_at) from prepkit_listing_audit_events e where e.listing_id=l.id and e.to_status='approved'),
  'categories', (select coalesce(jsonb_agg(category_id order by category_id), '[]') from prepkit_listing_categories where listing_id=l.id),
  'tags', (select coalesce(jsonb_agg(topic_id order by topic_id), '[]') from prepkit_listing_tags where listing_id=l.id),
  'roles', (select coalesce(jsonb_agg(role_id order by role_id), '[]') from prepkit_listing_roles where listing_id=l.id),
  'languages', (select coalesce(jsonb_agg(language_id order by language_id), '[]') from prepkit_listing_languages where listing_id=l.id),
  'editorialSummaries', case when ${currentEditorialSql} then (select jsonb_object_agg(k, v->'summary') from jsonb_each(l.editorial->'locales') as x(k, v)) else null end
)`;
/** Detail pages also carry the full reviewed editorial. */
const detailProjection = sql`${projection} || jsonb_build_object('editorial', case when ${currentEditorialSql} then l.editorial else null end)`;
/** One facet bucket over the matched, approved listings. */
export type SearchFacetRow = { facet: string; value: string; count: number };

export type PublicListing = {
  id: string;
  slug: string;
  title: string;
  description: string;
  publisher?: string | null;
  url: string;
  type: string;
  difficulty: string;
  priceModel: string;
  priceMinor: number | null;
  currency: string | null;
  featured: boolean;
  sponsored: boolean;
  disclosure: string | null;
  promotionEndsAt: string | null;
  upvotes: number;
  sourceRepo: string;
  sourceCommit: string | null;
  license: string;
  lastSynced: string | null;
  attribution: import("@/lib/prepkit/listings").ListingData["attribution"];
  contentMode: string;
  createdAt: string;
  updatedAt: string;
  reviewedAt?: string | null;
  categories: string[];
  tags: string[];
  roles: string[];
  languages: string[];
  /** Localized PrepKit summaries, keyed by locale, when editorial is current. */
  editorialSummaries?: Record<string, string> | null;
  /** Full reviewed editorial; present on detail reads only. */
  editorial?: unknown;
};

/** Internal callers pass partial input; facet values may be one or many. */
export type SearchInput = Omit<
  Partial<ListingSearch>,
  ListingFacetKey | "limit" | "query"
> &
  Partial<Record<ListingFacetKey, string | readonly string[]>> & {
    query: string;
    limit: number;
    /** Server-only editorial surfaces (home picks, related resources). */
    picks?: EditorialPicks;
  };

/**
 * Prompt 62 P1-25: curated surfaces. These licensed sources stay in the
 * directory and in search, but they are not interview-preparation picks:
 * Microsoft's Code-With Engineering Playbook documents a delivery team's
 * process (ceremonies, CI/CD, review checklists) and GitHub's Open Source
 * Guides cover running an open-source project. Reviewed 2026-10-06; extend
 * this list only after an editorial review, and never delete the records.
 */
export const EDITORIAL_PICK_EXCLUDED_SOURCES = [
  "engineering-playbook",
  "open-source-guides",
] as const;

/** `freeOnly` keeps listings whose price model is "free". Picks rank listings
 * with current reviewed PrepKit editorial first, and related picks rank by
 * shared topics. */
export type EditorialPicks = { freeOnly: boolean };

function values(value: string | readonly string[] | undefined): string[] {
  if (value === undefined) return [];
  return [...new Set(Array.isArray(value) ? value : [value as string])].sort();
}

const COLUMN_FACETS = {
  type: "type",
  difficulty: "difficulty",
  price: "price_model",
} as const;
const JOIN_FACETS = {
  category: ["prepkit_listing_categories", "category_id"],
  topic: ["prepkit_listing_tags", "topic_id"],
  role: ["prepkit_listing_roles", "role_id"],
  language: ["prepkit_listing_languages", "language_id"],
} as const;
const companyEvidence = sql`(select e.evidence->'launchPages' from prepkit_seed_evidence e
      where e.entity_kind='listing' and e.entity_id=l.id
      order by e.created_at desc, e.id desc limit 1)`;

/**
 * Prompt 64 P1-8: `/search` has one subject parameter, `topic`. A topic
 * value matches a listing's tags or its categories (both taxonomies share
 * ids such as `system-design`), and its count is distinct listings.
 */
const TOPIC_SUBJECTS = sql`(select listing_id, topic_id as value from prepkit_listing_tags
      union select listing_id, category_id from prepkit_listing_categories)`;

/** One facet's clause: OR within the facet (any of its values). */
function facetClause(key: ListingFacetKey, list: string[]): SQL | null {
  if (!list.length) return null;
  if (key === "topic")
    return sql`exists(select 1 from ${TOPIC_SUBJECTS} j where j.listing_id=l.id and j.value in ${list})`;
  if (key in COLUMN_FACETS)
    return sql`l.${sql.identifier(COLUMN_FACETS[key as keyof typeof COLUMN_FACETS])} in ${list}`;
  if (key in JOIN_FACETS) {
    const [table, column] = JOIN_FACETS[key as keyof typeof JOIN_FACETS];
    return sql`exists(select 1 from ${sql.identifier(table)} j where j.listing_id=l.id and j.${sql.identifier(column)} in ${list})`;
  }
  return sql`exists (
    select 1 from prepkit_companies c
    where c.slug in ${list} and c.status='approved'
    and ${companyEvidence} ? ('company-' || c.slug)
  )`;
}

/** Fixed relevance penalty for books on recognized skill queries. It is
 * larger than the text rank plus every boost (prompt 62), so a matching book
 * still follows all matching practice material. */
export const BOOK_PENALTY = 3;

/** Prompt 62 P1-25 relevance weights. The text rank is in [0, 1). A title
 * that holds every query term outranks any body-only match, a title that
 * holds the words in order ranks higher still, an exact multi-word phrase
 * anywhere beats the same words scattered, and reviewed editorial breaks
 * near ties. */
export const RELEVANCE_WEIGHTS = {
  titleTerms: 0.6,
  titlePhrase: 0.3,
  phrase: 0.25,
  topic: 0.3,
  language: 0.2,
  /** Current reviewed PrepKit editorial: a small tie-breaker for quality. */
  editorial: 0.15,
} as const;

/** A fixed weight as a numeric literal (a bound parameter would type as
 * integer next to `else 0`). */
const weight = (value: number) => sql.raw(value.toFixed(3));

/** Adjacent exact-word tsquery alternatives ("two <-> sum"), or null when
 * the query has no multi-word phrase. Exact words keep "two sums" in a
 * definition from counting as the phrase "two sum". */
export function phraseQuery(analysis: QueryAnalysis): string | null {
  const phrases = [
    analysis.tokens,
    ...analysis.synonyms.flatMap((synonym) => synonym.terms),
  ]
    .filter((words) => words.length > 1)
    .map((words) => `(${words.join(" <-> ")})`);
  return phrases.length ? phrases.join(" | ") : null;
}

/** Prompt 61 P3.9: text clause and relevance from the analyzed query. */
function textMatch(query: string, analysis: QueryAnalysis) {
  const normalized = normalizeSearchText(query);
  const groups = analysis.tokens.map((token) => `${token}:*`);
  for (const synonym of analysis.synonyms)
    groups.push(
      `(${synonym.terms.map((terms) => `(${terms.map((term) => `${term}:*`).join(" & ")})`).join(" | ")})`,
    );
  if (!groups.length) return null;
  const tsquery = sql`to_tsquery('simple', ${groups.join(" & ")})`;
  const phrase = phraseQuery(analysis);
  const topics = [...new Set(analysis.synonyms.flatMap((s) => s.topics))];
  const languages = [
    ...new Set(analysis.synonyms.flatMap((s) => s.languages ?? [])),
  ];
  const tagged = topics.length
    ? sql`exists(select 1 from prepkit_listing_tags t where t.listing_id=l.id and t.topic_id in ${topics})`
    : null;
  const spoken = languages.length
    ? sql`exists(select 1 from prepkit_listing_languages t where t.listing_id=l.id and t.language_id in ${languages})`
    : null;
  // A bare skill query also finds records tagged with that skill; extra
  // words must still match the text.
  const alternatives: SQL[] = [
    sql`l.search_vector @@ ${tsquery}`,
    sql`lower(l.title) %> ${normalized}`,
  ];
  if (!analysis.tokens.length) {
    if (tagged) alternatives.push(tagged);
    if (spoken) alternatives.push(spoken);
  }
  // Normalization 32 maps the rank into [0, 1) (rank / (rank + 1)), keeping
  // its order, so the topic boosts and the book penalty have fixed scale.
  let score: SQL = sql`ts_rank_cd(l.search_vector, ${tsquery}, 32) + word_similarity(${normalized}, lower(l.title)) * 0.01`;
  const title = sql`to_tsvector('simple', l.title)`;
  score = sql`${score} + case when ${title} @@ ${tsquery} then ${weight(RELEVANCE_WEIGHTS.titleTerms)} else 0 end`;
  if (phrase) {
    const adjacent = sql`to_tsquery('simple', ${phrase})`;
    score = sql`${score} + case when ${title} @@ ${adjacent} then ${weight(RELEVANCE_WEIGHTS.titlePhrase)} else 0 end + case when l.search_vector @@ ${adjacent} then ${weight(RELEVANCE_WEIGHTS.phrase)} else 0 end`;
  }
  score = sql`${score} + case when ${currentEditorialSql} then ${weight(RELEVANCE_WEIGHTS.editorial)} else 0 end`;
  if (tagged)
    score = sql`${score} + case when ${tagged} then ${weight(RELEVANCE_WEIGHTS.topic)} else 0 end`;
  if (spoken)
    score = sql`${score} + case when ${spoken} then ${weight(RELEVANCE_WEIGHTS.language)} else 0 end`;
  // Bounded book handling: a skill query prefers practice material over
  // books unless the visitor asked for books. The penalty is a fixed amount
  // above the whole score range, so a matching book follows matching
  // practice material but is never dropped from the results.
  if (analysis.bookIntent)
    score = sql`${score} + case when l.type='book' then 0.3 else 0 end`;
  else if (analysis.skillIntent)
    score = sql`${score} - case when l.type='book' then ${weight(BOOK_PENALTY)} else 0 end`;
  return {
    clause: sql`(${sql.join(alternatives, sql` or `)})`,
    score: sql`round((${score})::numeric, 8)::double precision`,
  };
}

function matching(input: SearchInput, relatedId?: string) {
  const base: SQL[] = [sql`l.status = 'approved'`];
  if (relatedId)
    base.push(
      sql`l.id <> ${relatedId}::uuid and exists(select 1 from prepkit_listing_categories a join prepkit_listing_categories b on a.category_id=b.category_id where a.listing_id=l.id and b.listing_id=${relatedId}::uuid)`,
    );
  let pickScore: SQL | null = null;
  if (input.picks) {
    base.push(
      sql`(l.source_repo is null or l.source_repo not in ${[...EDITORIAL_PICK_EXCLUDED_SOURCES]})`,
    );
    if (input.picks.freeOnly) base.push(sql`l.price_model = 'free'`);
    pickScore = sql`(case when ${currentEditorialSql} then 0.5 else 0 end)::double precision`;
    if (relatedId)
      pickScore = sql`${pickScore} + (select count(*) from prepkit_listing_tags a join prepkit_listing_tags b on a.topic_id=b.topic_id where a.listing_id=l.id and b.listing_id=${relatedId}::uuid)::double precision`;
  }
  const analysis = analyzeSearchQuery(input.query);
  let score: SQL = pickScore ?? sql`0::double precision`;
  const text = input.query ? textMatch(input.query, analysis) : null;
  if (text) {
    base.push(text.clause);
    score = pickScore ? sql`${text.score} + ${pickScore}` : text.score;
  } else if (input.query) base.push(sql`false`);
  const facets = Object.fromEntries(
    LISTING_FACET_KEYS.map((key) => [
      key,
      facetClause(key, values(input[key])),
    ]),
  ) as Record<ListingFacetKey, SQL | null>;
  const where = (except?: ListingFacetKey) =>
    sql.join(
      [
        ...base,
        ...LISTING_FACET_KEYS.filter((key) => key !== except).flatMap(
          (key) => facets[key] ?? [],
        ),
      ],
      sql` and `,
    );
  return { where, score, facets, analysis };
}

/** Facet rows for one facet over a given WHERE (`l` is the listing). */
function facetRows(key: ListingFacetKey, where: SQL): SQL {
  if (key in COLUMN_FACETS) {
    const column = sql.identifier(
      COLUMN_FACETS[key as keyof typeof COLUMN_FACETS],
    );
    return sql`select ${key}::text as facet, l.${column}::text as value, count(*)::int as count from prepkit_listings l where ${where} group by l.${column}`;
  }
  if (key === "topic")
    return sql`select 'topic'::text as facet, j.value::text as value, count(distinct l.id)::int as count from prepkit_listings l join ${TOPIC_SUBJECTS} j on j.listing_id=l.id where ${where} group by j.value`;
  if (key in JOIN_FACETS) {
    const [table, column] = JOIN_FACETS[key as keyof typeof JOIN_FACETS];
    return sql`select ${key}::text as facet, j.${sql.identifier(column)}::text as value, count(*)::int as count from prepkit_listings l join ${sql.identifier(table)} j on j.listing_id=l.id where ${where} group by j.${sql.identifier(column)}`;
  }
  return sql`select ${key}::text as facet, c.slug::text as value, count(*)::int as count from prepkit_listings l join prepkit_companies c on c.status='approved' and ${companyEvidence} ? ('company-' || c.slug) where ${where} group by c.slug`;
}

/** Prompt 61 P3.6: ordered keys per sort; every order ends on the id. */
/**
 * Prompt 70 P2-6: the difficulty sorts rank known levels in order; a listing
 * without a level (`unknown`) gets the `else` rank and sorts last in both
 * directions.
 */
export const DIFFICULTY_SORT_ORDER = {
  difficulty_asc: ["easy", "medium", "hard"],
  difficulty_desc: ["hard", "medium", "easy"],
} as const;
const difficultyRank = (levels: readonly string[]) =>
  sql.raw(
    `case l.difficulty ${levels
      .map((level, index) => `when '${level}' then ${index + 1}`)
      .join(" ")} else ${levels.length + 1} end`,
  );
const DIFFICULTY_ASC = difficultyRank(DIFFICULTY_SORT_ORDER.difficulty_asc);
const DIFFICULTY_DESC = difficultyRank(DIFFICULTY_SORT_ORDER.difficulty_desc);
const PRICE_FIRST = sql`case l.price_model when 'free' then 1 when 'freemium' then 2 when 'paid' then 3 else 4 end`;
const RANKED_SORTS = {
  difficulty_asc: DIFFICULTY_ASC,
  difficulty_desc: DIFFICULTY_DESC,
  free_first: PRICE_FIRST,
} as const;

export type SearchResult = {
  items: PublicListing[];
  /** Counts over the matched rows (every facet applied). */
  facets: SearchFacetRow[];
  /** Prompt 61 P3.8: per facet, counts with every other facet applied. */
  facetCounts: SearchFacetRow[];
  total: number;
  nextCursor: string | null;
  revision: string;
  /** 1-based page for page reads; null for cursor reads. */
  page: number | null;
  pageCount: number;
  pageSize: number;
  /** Relevance help for the page: a recognized skill and its synonym ids. */
  synonyms: string[];
};

/** A transactional DB revision invalidates Redis keys, even if Redis is down.
 * Repeatable-read keeps facets, cursor generation and page rows on one snapshot. */
export async function searchListings(
  db: DB,
  input: SearchInput,
  relatedId?: string,
): Promise<SearchResult> {
  if (input.page && input.cursor) throw new ListingError("BAD_REQUEST");
  return db.transaction(
    async (tx) => {
      const [generation] = await tx.execute<{ revision: string }>(
        sql`select revision::text from prepkit_listing_revision where id=1`,
      );
      if (!generation) throw new Error("Missing listing revision");
      const revision = generation.revision;
      if (relatedId) {
        const [visible] = await tx.execute(
          sql`select id from prepkit_listings where id=${relatedId}::uuid and status='approved'`,
        );
        if (!visible) throw new ListingError("NOT_FOUND");
      }
      // A page link built on an older catalog is stale, never reinterpreted.
      if (input.revision && input.revision !== revision)
        throw new ListingError("CONFLICT");
      const sort = input.sort ?? "relevance";
      const normalized = {
        query: input.query,
        sort,
        limit: input.limit,
        picks: input.picks ?? null,
        ...Object.fromEntries(
          LISTING_FACET_KEYS.map((key) => [key, values(input[key])]),
        ),
      };
      const filter = hashInput({ ...normalized, relatedId });
      let cursor: z.infer<typeof cursorSchema> | undefined;
      let offsetCursor: z.infer<typeof offsetCursorSchema> | undefined;
      if (input.cursor) {
        try {
          const raw = JSON.parse(
            Buffer.from(input.cursor, "base64url").toString(),
          ) as { v?: unknown };
          if (raw.v === 2) offsetCursor = offsetCursorSchema.parse(raw);
          else cursor = cursorSchema.parse(raw);
        } catch {
          throw new ListingError("BAD_REQUEST");
        }
        const parsed = cursor ?? offsetCursor;
        if (parsed?.filter !== filter) throw new ListingError("BAD_REQUEST");
        if (parsed.revision !== revision) throw new ListingError("CONFLICT");
      }
      const ranked = sort in RANKED_SORTS;
      // Keyset cursors serve the original sorts; offset cursors the rest.
      if ((ranked && cursor) || (!ranked && offsetCursor))
        throw new ListingError("BAD_REQUEST");
      return cached(
        {
          revision,
          normalized,
          cursor: input.cursor ?? null,
          page: input.page ?? null,
          relatedId,
        },
        async () => {
          const { where, score, facets, analysis } = matching(input, relatedId);
          const chronological = sort === "newest" || sort === "checked";
          const sortAt =
            sort === "checked"
              ? sql`coalesce((select max(e.created_at) from prepkit_listing_audit_events e where e.listing_id=l.id and e.to_status='approved'), 'epoch'::timestamptz)`
              : sql`l.created_at`;
          const rank = ranked
            ? RANKED_SORTS[sort as keyof typeof RANKED_SORTS]
            : sql`0`;
          const cte = sql`with matched as (select l.*, ${score} as score, ${sortAt} as sort_at, ${rank} as sort_rank from prepkit_listings l where ${where()})`;
          if (cursor && chronological && !cursor.sortAt)
            throw new ListingError("BAD_REQUEST");
          const seek = cursor
            ? chronological
              ? sql`where (l.sort_at, l.id) < (${cursor.sortAt}::timestamptz, ${cursor.id}::uuid)`
              : sql`where (l.score, ${featuredNow}, l.upvotes, l.created_at, l.id) < (${cursor.score}, ${cursor.featured}, ${cursor.upvotes}, ${cursor.createdAt}::timestamptz, ${cursor.id}::uuid)`
            : sql``;
          const order = chronological
            ? sql`l.sort_at desc, l.id desc`
            : ranked
              ? sql`l.sort_rank asc, l.score desc, l.created_at desc, l.id desc`
              : sql`score desc, ${featuredNow} desc, upvotes desc, created_at desc, id desc`;
          const offset = input.page
            ? (input.page - 1) * input.limit
            : (offsetCursor?.offset ?? 0);
          const rows = await tx.execute<{
            payload: PublicListing;
            score: number;
            sortAt: string;
          }>(
            sql`${cte} select ${projection} as payload, l.score, to_char(l.sort_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "sortAt" from matched l ${seek} order by ${order} limit ${input.limit + 1} offset ${offset}`,
          );
          const facetRowsAll = await tx.execute<SearchFacetRow>(sql`${cte}
        select 'type' as facet, type as value, count(*)::int as count from matched group by type
        union all select 'difficulty', difficulty, count(*)::int from matched group by difficulty
        union all select 'price', price_model, count(*)::int from matched group by price_model
        union all select 'category', category_id, count(*)::int from matched join prepkit_listing_categories on listing_id=matched.id group by category_id
        union all select 'topic', j.value, count(distinct matched.id)::int from matched join ${TOPIC_SUBJECTS} j on j.listing_id=matched.id group by j.value
        union all select 'role', role_id, count(*)::int from matched join prepkit_listing_roles on listing_id=matched.id group by role_id
        union all select 'language', language_id, count(*)::int from matched join prepkit_listing_languages on listing_id=matched.id group by language_id
        union all select 'company', c.slug, count(*)::int from matched l join prepkit_companies c on c.status='approved' and ${companyEvidence} ? ('company-' || c.slug) group by c.slug
        order by facet, value`);
          const [total] = await tx.execute<{ count: number }>(
            sql`${cte} select count(*)::int as count from matched`,
          );
          const count = total?.count ?? 0;
          const selected = LISTING_FACET_KEYS.filter((key) => facets[key]);
          // Self-excluding counts only differ for facets with a selection.
          const facetCounts = selected.length
            ? [
                ...Array.from(facetRowsAll).filter(
                  (row) => !selected.includes(row.facet as ListingFacetKey),
                ),
                ...Array.from(
                  await tx.execute<SearchFacetRow>(
                    sql.join(
                      selected.map((key) => facetRows(key, where(key))),
                      sql` union all `,
                    ),
                  ),
                ),
              ].sort(
                (a, b) =>
                  a.facet.localeCompare(b.facet) ||
                  a.value.localeCompare(b.value),
              )
            : Array.from(facetRowsAll);
          const page = rows.slice(0, input.limit);
          const last = page.at(-1);
          const more = rows.length > input.limit && last;
          const nextCursor =
            more && !input.page
              ? Buffer.from(
                  JSON.stringify(
                    ranked
                      ? {
                          v: 2,
                          revision,
                          filter,
                          offset: offset + input.limit,
                        }
                      : {
                          v: 1,
                          revision,
                          filter,
                          score: last.score,
                          ...(chronological ? { sortAt: last.sortAt } : {}),
                          featured: last.payload.featured,
                          upvotes: last.payload.upvotes,
                          createdAt: new Date(
                            last.payload.createdAt,
                          ).toISOString(),
                          id: last.payload.id,
                        },
                  ),
                ).toString("base64url")
              : null;
          return {
            items: page.map((row) => row.payload),
            facets: Array.from(facetRowsAll),
            facetCounts,
            total: count,
            nextCursor,
            revision,
            page: input.page ?? null,
            pageCount: Math.max(1, Math.ceil(count / input.limit)),
            pageSize: input.limit,
            synonyms: analysis.synonyms.map((item) => item.id),
          } satisfies SearchResult;
        },
        { namespace: "prepkit:listings:search:v4", ttlSeconds: 60 },
      );
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export async function listingBySlug(db: DB, slug: string) {
  return db.transaction(
    async (tx) => {
      const [generation] = await tx.execute<{ revision: string }>(
        sql`select revision::text from prepkit_listing_revision where id=1`,
      );
      if (!generation) throw new Error("Missing listing revision");
      return cached(
        { revision: generation.revision, slug },
        async () => {
          const [row] = await tx.execute<{ payload: PublicListing }>(
            sql`select ${detailProjection} as payload from prepkit_listings l where l.slug=${slug} and l.status='approved' limit 1`,
          );
          if (!row) throw new ListingError("NOT_FOUND");
          return row.payload;
        },
        { namespace: "prepkit:listings:detail:v2", ttlSeconds: 60 },
      );
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}
