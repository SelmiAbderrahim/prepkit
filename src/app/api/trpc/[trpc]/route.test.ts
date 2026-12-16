import { TRPCError } from "@trpc/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const fetchRequestHandlerMock = vi.hoisted(() =>
  vi.fn(async () => new Response("ok")),
);
vi.mock("@trpc/server/adapters/fetch", () => ({
  fetchRequestHandler: fetchRequestHandlerMock,
}));

import {
  GET,
  POST,
  PRIVATE_POST_ONLY_READS,
  PUBLIC_DIRECTORY_READS,
  logTrpcError,
  registryResponseMeta,
  trpcResponseMeta,
} from "./route";

/**
 * The regression this guards: production stdout used to receive
 * `error.message` and `error.cause` verbatim. Both carry caller data — a zod
 * message quotes the rejected field values, and the PDF sidecar's failure
 * (attached as `cause`) echoes the document model back. Container logs are
 * shipped and retained, so a caller's private form values were
 * ending up somewhere far cheaper to read than the database.
 */

const ORIGINAL_NODE_ENV = process.env.NODE_ENV;

function withNodeEnv(value: string | undefined) {
  // NODE_ENV is readonly in the Next types but a plain string at runtime.
  (process.env as Record<string, string | undefined>).NODE_ENV = value;
}

afterEach(() => {
  withNodeEnv(ORIGINAL_NODE_ENV);
  vi.restoreAllMocks();
});

/** A failure whose message AND cause both carry buyer data. */
function leakyError(code: TRPCError["code"] = "INTERNAL_SERVER_ERROR") {
  return new TRPCError({
    code,
    message: 'Invalid input: employerName "Acme Roofing", ssnLast4 "6789"',
    cause: new Error("pdf sidecar 500: grossPay=8421.55 employee=Maya Ortiz"),
  });
}

describe("logTrpcError in production", () => {
  it("never logs an interview failure in any environment", () => {
    for (const environment of ["development", "test", "production"]) {
      withNodeEnv(environment);
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      logTrpcError({ path: "interview.complete", error: leakyError() });
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
  });

  it("logs only code, path and name", () => {
    withNodeEnv("production");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    logTrpcError({ path: "pdf.renderClean", error: leakyError() });

    expect(spy).toHaveBeenCalledTimes(1);
    const [label, fields] = spy.mock.calls[0] as [string, unknown];
    expect(label).toBe("❌ tRPC failed");
    expect(fields).toEqual({
      code: "INTERNAL_SERVER_ERROR",
      path: "pdf.renderClean",
      name: "TRPCError",
    });
  });

  it("leaks neither the message nor the cause into the log line", () => {
    withNodeEnv("production");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    logTrpcError({ path: "pdf.renderClean", error: leakyError() });

    const serialized = JSON.stringify(spy.mock.calls);
    expect(serialized).not.toContain("Acme Roofing");
    expect(serialized).not.toContain("6789");
    expect(serialized).not.toContain("Maya Ortiz");
    expect(serialized).not.toContain("8421.55");
  });

  it("names the path when tRPC could not resolve one", () => {
    withNodeEnv("production");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    logTrpcError({ path: undefined, error: leakyError() });

    expect(spy.mock.calls[0]?.[1]).toMatchObject({ path: "<no-path>" });
  });

  it("stays silent on BAD_REQUEST — caller error, and the noisiest code", () => {
    withNodeEnv("production");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    logTrpcError({ path: "calc.preview", error: leakyError("BAD_REQUEST") });

    expect(spy).not.toHaveBeenCalled();
  });

  it("redacts under any non-development NODE_ENV, not just production", () => {
    withNodeEnv("test");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    logTrpcError({ path: "checkout.createSession", error: leakyError() });

    expect(JSON.stringify(spy.mock.calls)).not.toContain("Acme Roofing");
  });
});

describe("logTrpcError in development", () => {
  it("keeps the full message and cause", () => {
    withNodeEnv("development");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = leakyError();

    logTrpcError({ path: "pdf.renderClean", error });

    expect(spy).toHaveBeenCalledWith(
      `❌ tRPC failed on pdf.renderClean: ${error.message}`,
      error.cause,
    );
  });

  it("falls back to the error itself when there is no cause", () => {
    withNodeEnv("development");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = new TRPCError({ code: "NOT_FOUND", message: "nope" });

    logTrpcError({ path: "documents.get", error });

    expect(spy).toHaveBeenCalledWith(
      "❌ tRPC failed on documents.get: nope",
      error,
    );
  });

  it("still logs BAD_REQUEST locally — that is what dev logs are for", () => {
    withNodeEnv("development");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    logTrpcError({ path: "calc.preview", error: leakyError("BAD_REQUEST") });

    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("registry API cache metadata", () => {
  it("PK55-001 refuses private bearer reads over GET and marks every private response no-store", async () => {
    fetchRequestHandlerMock.mockClear();
    for (const path of PRIVATE_POST_ONLY_READS) {
      const response = await GET(
        new Request(`http://localhost:3000/api/trpc/${path}?input=canary`),
      );
      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe("POST");
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    const batch = await GET(
      new Request(
        "http://localhost:3000/api/trpc/registries.categories,submissions.status?batch=1&input=canary",
      ),
    );
    expect(batch.status).toBe(405);
    expect(fetchRequestHandlerMock).not.toHaveBeenCalled();

    const post = new Request(
      "http://localhost:3000/api/trpc/submissions.status",
      { method: "POST" },
    );
    await expect(POST(post)).resolves.toHaveProperty("status", 200);
    expect(fetchRequestHandlerMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ req: post }),
    );
    for (const metadata of [
      { paths: ["submissions.status"], errors: [], type: "query" },
      { paths: ["listings.search"], errors: [{}], type: "query" },
      { paths: ["listings.upvote"], errors: [], type: "mutation" },
    ]) {
      expect(trpcResponseMeta(metadata)).toEqual({
        headers: { "cache-control": "no-store" },
      });
    }
  });

  it("passes HTTP requests through the configured tRPC adapter", async () => {
    const request = new Request(
      "http://localhost:3000/api/trpc/registries.categories",
    );
    await expect(GET(request)).resolves.toHaveProperty("status", 200);
    expect(fetchRequestHandlerMock).toHaveBeenCalledWith(
      expect.objectContaining({ req: request }),
    );
  });

  it("caches only successful registry queries", () => {
    expect(
      registryResponseMeta({
        paths: ["registries.categories", "registries.topics"],
        errors: [],
        type: "query",
      }),
    ).toEqual({
      headers: {
        "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    });

    for (const metadata of [
      { paths: ["registries.categories"], errors: [], type: "mutation" },
      { paths: ["registries.categories"], errors: [{}], type: "query" },
      { paths: undefined, errors: [], type: "query" },
      { paths: [], errors: [], type: "query" },
      {
        paths: ["registries.categories", "example.hello"],
        errors: [],
        type: "query",
      },
    ]) {
      expect(registryResponseMeta(metadata)).toEqual({});
    }
  });

  it("caches every approved public directory read for only 60 seconds", () => {
    for (const path of PUBLIC_DIRECTORY_READS) {
      expect(
        registryResponseMeta({ paths: [path], errors: [], type: "query" }),
      ).toEqual({
        headers: {
          "cache-control": "public, s-maxage=60, stale-while-revalidate=300",
        },
      });
    }
  });

  it("never shares a session-dependent question read (prompt 61)", () => {
    expect(PUBLIC_DIRECTORY_READS.has("companyQuestions.questionCatalog")).toBe(
      true,
    );
    expect(
      registryResponseMeta({
        paths: ["companyQuestions.randomQuestion"],
        errors: [],
        type: "query",
      }),
    ).toEqual({});
    expect(
      registryResponseMeta({
        paths: [
          "companyQuestions.questionCatalog",
          "companyQuestions.randomQuestion",
        ],
        errors: [],
        type: "query",
      }),
    ).toEqual({});
  });

  it("uses the shorter lifetime for mixed registry and directory batches", () => {
    expect(
      registryResponseMeta({
        paths: ["registries.categories", "listings.search"],
        errors: [],
        type: "query",
      }),
    ).toEqual({
      headers: {
        "cache-control": "public, s-maxage=60, stale-while-revalidate=300",
      },
    });
  });

  it("never caches member-sensitive, failed, mutation, or empty batches", () => {
    for (const metadata of [
      { paths: ["listings.upvoteState"], errors: [], type: "query" },
      {
        paths: ["registries.categories", "listings.upvoteState"],
        errors: [],
        type: "query",
      },
      { paths: ["listings.search"], errors: [{}], type: "query" },
      { paths: ["listings.search"], errors: [], type: "mutation" },
      { paths: undefined, errors: [], type: "query" },
      { paths: [], errors: [], type: "query" },
    ]) {
      expect(registryResponseMeta(metadata)).toEqual({});
    }
  });
});

describe("interview request privacy boundary", () => {
  it("rejects malformed paths, cross-origin and credential-bearing requests", async () => {
    await expect(
      GET({ url: "http://localhost/%E0%A4%A" } as Request),
    ).resolves.toHaveProperty("status", 400);

    for (const request of [
      new Request("http://localhost/api/trpc/interview.read", {
        headers: { origin: "https://evil.invalid" },
      }),
      new Request("http://localhost/api/trpc/interview.read", {
        headers: { authorization: "Bearer synthetic" },
      }),
      new Request("http://localhost/api/trpc/interview.read", {
        headers: { "x-api-key": "synthetic" },
      }),
      new Request("http://localhost/api/trpc/interview.read", {
        headers: { "x-provider-key": "synthetic" },
      }),
      new Request(
        `http://localhost/api/trpc/interview.read?input=${"x".repeat(5000)}`,
      ),
    ]) {
      const response = await GET(request);
      expect(response.status).toBe(400);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  });

  it("rejects absent, wrong, oversized, secret-shaped and malformed JSON bodies", async () => {
    const cases = [
      new Request("http://localhost/api/trpc/interview.prepare", {
        method: "POST",
      }),
      new Request("http://localhost/api/trpc/interview.prepare", {
        method: "POST",
        headers: { "content-type": "application/json" },
      }),
      new Request("http://localhost/api/trpc/interview.prepare", {
        method: "POST",
        body: "{}",
        headers: { "content-type": "text/plain" },
      }),
      new Request("http://localhost/api/trpc/interview.prepare", {
        method: "POST",
        body: "x".repeat(65537),
        headers: { "content-type": "application/json" },
      }),
      new Request("http://localhost/api/trpc/interview.prepare", {
        method: "POST",
        body: JSON.stringify({ providerKey: `sk-${"x".repeat(20)}` }),
        headers: { "content-type": "application/json" },
      }),
      new Request("http://localhost/api/trpc/interview.prepare", {
        method: "POST",
        body: "{",
        headers: { "content-type": "application/json" },
      }),
    ];
    for (const request of cases) {
      await expect(POST(request)).resolves.toHaveProperty("status", 400);
    }
  });

  it("normalizes stream read failures before the adapter", async () => {
    const body = new ReadableStream({
      pull(controller) {
        controller.error(new Error("synthetic body failure"));
      },
    });
    const response = await POST(
      new Request("http://localhost/api/trpc/interview.prepare", {
        method: "POST",
        body,
        duplex: "half",
        headers: { "content-type": "application/json" },
      } as RequestInit),
    );
    expect(response.status).toBe(400);
  });

  it("passes safe GET and JSON POST requests through with no-store responses", async () => {
    for (const request of [
      new Request("http://localhost/api/trpc/interview.read"),
      new Request("http://localhost/api/trpc/interview.prepare", {
        method: "POST",
        body: JSON.stringify({ json: { sessionId: "synthetic" } }),
        headers: { "content-type": "application/json; charset=utf-8" },
      }),
    ]) {
      const response =
        request.method === "POST" ? await POST(request) : await GET(request);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  });
});
