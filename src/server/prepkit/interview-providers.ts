import "server-only";
import {
  type InterviewModelCatalog,
  type InterviewModelOption,
  type InterviewModelOutputLimit,
  OPENROUTER_ORIGIN,
  RECOMMENDED_INTERVIEW_MODELS,
  interviewModel,
  usdPerTokenToPer1k,
} from "@/lib/prepkit/interview";
import { z } from "zod";

// T2: fixed public metadata endpoint; no key, configurable origin or redirect.
// The envelope is strict; each entry is judged on its own. One entry this
// build does not understand (for example an alias id such as
// `~vendor/model-latest`, which the live catalog started to list) must not
// make every model unavailable. It is skipped, and the selected model is
// still validated against the strict `interviewModel` pattern on create.
const catalog = z.object({ data: z.array(z.unknown()).max(10000) });
const optionalText = (max: number) =>
  z.string().max(max).optional().catch(undefined);
const catalogEntry = z.object({
  id: interviewModel,
  name: optionalText(200),
  description: optionalText(20000),
  context_length: z
    .number()
    .int()
    .positive()
    .max(100_000_000)
    .optional()
    .catch(undefined),
  architecture: z.object({
    input_modalities: z.array(z.string()).max(20),
    output_modalities: z.array(z.string()).max(20),
  }),
  // A malformed price makes the price unknown, never the entry unusable.
  pricing: z
    .object({ prompt: z.unknown(), completion: z.unknown() })
    .partial()
    .optional()
    .catch(undefined),
  // Absent means "not reported"; a present list must name an output cap.
  supported_parameters: z.array(z.string().max(64)).max(200).optional(),
  expiration_date: z.string().max(40).nullable().optional().catch(undefined),
});
type CatalogEntry = z.infer<typeof catalogEntry>;

// P2.4: conservative, tested exclusions on id and display-name tokens. These
// are not chat interviewers: batch-priced variants, guard/safety/moderation
// classifiers, embeddings, translation-only models and routers (including
// the `openrouter/` meta-router namespace and variable `-1` prices).
const excludedTokens = new Set([
  "batch",
  "guard",
  "safeguard",
  "safety",
  "moderation",
  "moderations",
  "embed",
  "embedding",
  "embeddings",
  "translate",
  "translation",
  "translator",
  "router",
  "apply",
  "auto",
]);
function tokens(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}
function excluded(entry: CatalogEntry, today: string): boolean {
  if (entry.id.endsWith(":batch") || entry.id.startsWith("openrouter/"))
    return true;
  const words = [...tokens(entry.id), ...tokens(entry.name ?? "")];
  if (words.some((word) => excludedTokens.has(word) || /^mt\d*$/.test(word)))
    return true;
  if (/\btranslation model\b/i.test(entry.description ?? "")) return true;
  const prices = [entry.pricing?.prompt, entry.pricing?.completion];
  if (
    prices.some((price) => typeof price === "string" && price.startsWith("-"))
  )
    return true;
  // Retired endpoints: an expiration date before today (UTC).
  const expires = entry.expiration_date?.slice(0, 10);
  return Boolean(
    expires && /^\d{4}-\d{2}-\d{2}$/.test(expires) && expires < today,
  );
}
function outputLimit(
  parameters: string[] | undefined,
): InterviewModelOutputLimit | null | false {
  if (!parameters) return null;
  if (parameters.includes("max_tokens")) return "max_tokens";
  if (parameters.includes("max_completion_tokens"))
    return "max_completion_tokens";
  return false;
}
function label(entry: CatalogEntry): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: strip controls
  const name = entry.name?.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return name ? name.slice(0, 120) : entry.id;
}

/** Pure projection of one parsed catalog body; exported for tests. */
export function projectInterviewModels(
  body: unknown,
  now = new Date(),
): InterviewModelOption[] {
  const data = catalog.parse(body);
  const today = now.toISOString().slice(0, 10);
  const ranks = new Map<string, number>(
    RECOMMENDED_INTERVIEW_MODELS.map((item, index) => [item.id, index + 1]),
  );
  const seen = new Set<string>();
  const options: InterviewModelOption[] = [];
  for (const raw of data.data) {
    const parsed = catalogEntry.safeParse(raw);
    if (!parsed.success) continue;
    const entry = parsed.data;
    const { input_modalities: input, output_modalities: output } =
      entry.architecture;
    if (!input.includes("text") || output.length !== 1 || output[0] !== "text")
      continue;
    const limit = outputLimit(entry.supported_parameters);
    if (limit === false || excluded(entry, today) || seen.has(entry.id))
      continue;
    seen.add(entry.id);
    const rank = ranks.get(entry.id);
    options.push({
      id: entry.id,
      label: label(entry),
      inputPricePer1k: usdPerTokenToPer1k(entry.pricing?.prompt),
      outputPricePer1k: usdPerTokenToPer1k(entry.pricing?.completion),
      contextLength: entry.context_length ?? null,
      outputLimit: limit,
      recommended: rank !== undefined,
      ...(rank !== undefined ? { rank } : {}),
    });
  }
  return options.sort((left, right) =>
    left.rank !== right.rank
      ? (left.rank ?? Number.MAX_SAFE_INTEGER) -
        (right.rank ?? Number.MAX_SAFE_INTEGER)
      : left.id < right.id
        ? -1
        : left.id > right.id
          ? 1
          : 0,
  );
}

async function fetchCatalog(): Promise<InterviewModelOption[]> {
  const response = await fetch(`${OPENROUTER_ORIGIN}/api/v1/models`, {
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    cache: "no-store",
  });
  if (!response.ok || !response.body)
    throw new Error("interviewProviderUnavailable");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 8_000_000) throw new Error("interviewProviderUnavailable");
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel();
  }
  const models = projectInterviewModels(
    JSON.parse(Buffer.concat(chunks).toString("utf8")),
  );
  if (!models.length) throw new Error("interviewProviderUnavailable");
  return models;
}

export const CATALOG_TTL_MS = 300_000;
/** A failed refresh serves the last good catalog for at most this long. */
export const CATALOG_MAX_STALE_MS = 86_400_000;
/** After a failed refresh, wait this long before the next attempt. */
export const CATALOG_RETRY_MS = 60_000;

let cached:
  | { fetchedAt: number; retryAt: number; models: InterviewModelOption[] }
  | undefined;
let stale = false;
let inflight: Promise<void> | undefined;

function snapshot(): InterviewModelCatalog {
  if (!cached) throw new Error("interviewProviderUnavailable");
  return {
    models: cached.models.map((model) => ({ ...model })),
    stale,
    fetchedAt: new Date(cached.fetchedAt).toISOString(),
  };
}

/**
 * P2.4: the one eligible set used by `interview.models` and by session
 * creation. Fresh for five minutes; when a refresh fails, the last good
 * catalog is served with `stale: true` for up to 24 hours, then the provider
 * is unavailable until a refresh succeeds.
 */
export async function eligibleInterviewModels(): Promise<InterviewModelCatalog> {
  const now = Date.now();
  if (
    cached &&
    (now < cached.fetchedAt + CATALOG_TTL_MS || now < cached.retryAt)
  )
    return withinStaleCap(now);
  inflight ??= fetchCatalog()
    .then((models) => {
      cached = { fetchedAt: Date.now(), retryAt: 0, models };
      stale = false;
    })
    .catch(() => {
      if (cached) {
        stale = true;
        cached.retryAt = Date.now() + CATALOG_RETRY_MS;
      }
    })
    .finally(() => {
      inflight = undefined;
    });
  await inflight;
  return withinStaleCap(Date.now());
}
function withinStaleCap(now: number): InterviewModelCatalog {
  if (!cached || now > cached.fetchedAt + CATALOG_MAX_STALE_MS)
    throw new Error("interviewProviderUnavailable");
  return snapshot();
}

/** Compatibility projection: eligible ids only. */
export async function interviewModels(): Promise<string[]> {
  return (await eligibleInterviewModels()).models.map((model) => model.id);
}
