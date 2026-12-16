import { localeFromHeaders, translateError } from "@/lib/i18n/errors";
import { redactInterviewText } from "@/lib/prepkit/interview";
import { siteConfig } from "@/lib/seo/site";
import { createContext } from "@/server/trpc/context";
import { appRouter } from "@/server/trpc/root";
import type { TRPCError } from "@trpc/server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";

/**
 * Log one failed tRPC call — and nothing the caller typed.
 *
 * Production gets `code` / `path` / `name` and stops there. `error.message`
 * and `error.cause` are BOTH withheld, because both carry user data: a zod
 * `BAD_REQUEST` message quotes the offending field values (employer name,
 * gross pay, SSN last-4), and `renderOrTranslate` attaches the PDF-sidecar
 * failure — whose body echoes the document model — as `cause`. Container
 * stdout is shipped, retained, and read by more people than the database is,
 * so PII must not enter it.
 *
 * The triplet is still enough to act on: the code says what class of failure
 * it was, the path says which procedure, and the name distinguishes a
 * TRPCError from a leaked provider error type. Anything finer belongs in
 * `src/lib/audit.ts`, which redacts before it emits.
 *
 * Development keeps the full message + cause. That is the point of running
 * locally, and there is no real buyer data there.
 *
 * Logging at all (rather than swallowing) is deliberate: user-facing messages
 * are translated and generic ("Something went wrong"), so with no line at all
 * a provider 401 arrives as an untraceable 500.
 */
export function logTrpcError({
  path,
  error,
}: {
  path?: string;
  error: TRPCError;
}): void {
  if (path?.startsWith("interview.")) return;
  const isDevelopment = process.env.NODE_ENV === "development";
  // Bad input is the caller's problem and the noisiest code by far; it is
  // only worth a line while someone is watching the dev server.
  if (!isDevelopment && error.code === "BAD_REQUEST") return;
  if (isDevelopment) {
    console.error(
      `❌ tRPC failed on ${path}: ${error.message}`,
      error.cause ?? error,
    );
    return;
  }
  console.error("❌ tRPC failed", {
    code: error.code,
    path: path ?? "<no-path>",
    name: error.name,
  });
}

/**
 * Prompt 53: anonymous, session-independent directory reads. Each procedure
 * below is a `publicProcedure` whose successful payload depends only on its
 * input (never on the session, cookies, or locale), and the server already
 * caches the same data for 60 seconds (Redis listing cache and the directory
 * `unstable_cache`). A shared cache may therefore hold a success for as long.
 */
export const PUBLIC_DIRECTORY_READS: ReadonlySet<string> = new Set([
  "listings.search",
  "listings.detail",
  "listings.related",
  "listings.byCategory",
  "listings.byType",
  "companyQuestions.companyBySlug",
  "companyQuestions.companies",
  "companyQuestions.questionBySlug",
  "companyQuestions.questionsByTopic",
  "companyQuestions.questionsByPattern",
  // Prompt 61 P2.3. `randomQuestion` reads the session and is never cached.
  "companyQuestions.questionCatalog",
  "companyQuestions.questionFacets",
  "companyQuestions.practiceQuestion",
  "roadmaps.bySlug",
  "roadmaps.index",
  "roadmaps.search",
]);

/**
 * Everything about the adapter that does not depend on the request. Hoisted
 * out of the handler so the wiring — `onError` above all — is evaluated (and
 * therefore covered) at import rather than only on a failing request.
 */
export function registryResponseMeta({
  paths,
  errors,
  type,
}: {
  paths?: readonly string[];
  errors: readonly unknown[];
  type: string;
}) {
  if (type !== "query" || errors.length > 0 || !paths?.length) return {};
  if (paths.every((path) => path.startsWith("registries.")))
    return {
      headers: {
        "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    };
  // A batch is cached only when every call in it is cacheable; the shorter
  // directory lifetime then bounds the whole response.
  if (
    paths.every(
      (path) =>
        path.startsWith("registries.") || PUBLIC_DIRECTORY_READS.has(path),
    )
  )
    return {
      headers: {
        "cache-control": "public, s-maxage=60, stale-while-revalidate=300",
      },
    };
  return {};
}

/**
 * Prompt 56 (PK55-001): queries whose input is a bearer capability or
 * personal data. A GET would put that input in the request target, where
 * proxies, access logs, APM, and browser history keep it. These procedures
 * are answered only over POST (tRPC method override); a GET is refused
 * before the input is parsed or a context is created.
 */
export const PRIVATE_POST_ONLY_READS: ReadonlySet<string> = new Set([
  "submissions.status",
  "growth.manage",
  "members.lookupMember",
]);

/**
 * The adapter's response metadata: the public cache policy above, and
 * `no-store` for everything it does not mark cacheable — member, private
 * capability, failed, and mutation responses alike.
 */
export function trpcResponseMeta(
  opts: Parameters<typeof registryResponseMeta>[0],
) {
  const meta = registryResponseMeta(opts);
  return meta.headers ? meta : { headers: { "cache-control": "no-store" } };
}

const options = {
  router: appRouter,
  endpoint: "/api/trpc",
  createContext,
  responseMeta: trpcResponseMeta,
  onError: logTrpcError,
  // Lets private reads travel in a POST body (see PRIVATE_POST_ONLY_READS).
  allowMethodOverride: true,
};

const handler = async (request: Request) => {
  let req = request;
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(new URL(req.url).pathname);
  } catch {
    return new Response(null, { status: 400 });
  }
  const paths = decodedPath.slice(decodedPath.lastIndexOf("/") + 1).split(",");
  if (
    req.method !== "POST" &&
    paths.some((path) => PRIVATE_POST_ONLY_READS.has(path))
  )
    return new Response(null, {
      status: 405,
      headers: { Allow: "POST", "Cache-Control": "no-store" },
    });
  if (!paths.some((path) => path.startsWith("interview.")))
    return fetchRequestHandler({ ...options, req });
  // T1/T3/T4: guard practice calls before JSON parsing and development logging.
  const reject = () =>
    Response.json(
      {
        error: translateError(
          "interviewValidation",
          localeFromHeaders(req.headers),
        ),
      },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  const origin = req.headers.get("origin");
  if (
    (origin && origin !== new URL(siteConfig.url).origin) ||
    req.headers.has("authorization") ||
    req.headers.has("x-api-key") ||
    req.headers.has("x-provider-key") ||
    req.url.length > 4096
  )
    return reject();
  if (req.method === "POST") {
    if (!req.headers.get("content-type")?.startsWith("application/json"))
      return reject();
    const reader = req.body?.getReader();
    if (!reader) return reject();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.byteLength;
        if (size > 65536) {
          await reader.cancel();
          return reject();
        }
        chunks.push(part.value);
      }
      const body = Buffer.concat(chunks).toString("utf8");
      if (redactInterviewText(body) !== body) return reject();
      JSON.parse(body);
      req = new Request(req.url, {
        method: "POST",
        headers: req.headers,
        body,
      });
    } catch {
      return reject();
    }
  }
  const response = await fetchRequestHandler({ ...options, req });
  response.headers.set("Cache-Control", "no-store");
  return response;
};

export { handler as GET, handler as POST };
