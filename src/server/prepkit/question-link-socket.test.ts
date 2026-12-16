/** @vitest-environment node */
import http from "node:http";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const transport = vi.hoisted(() => ({ port: 0 }));

vi.mock("node:dns/promises", () => ({
  lookup: vi.fn(async () => [{ address: "93.184.216.34", family: 4 }]),
}));

vi.mock("node:https", async () => {
  const actual = await vi.importActual<typeof import("node:http")>("node:http");
  return {
    default: {
      request: (
        _url: URL,
        options: { method?: string; signal?: AbortSignal },
        callback: (response: import("node:http").IncomingMessage) => void,
      ) =>
        actual.request(
          {
            host: "127.0.0.1",
            port: transport.port,
            path: "/question",
            method: options.method,
            signal: options.signal,
          },
          callback,
        ),
    },
  };
});

import { checkRepositoryLink } from "../../../scripts/prepkit-seed/link-health";

let server: http.Server;
let closedBeforeBody = false;
let bodyWrites = 0;

beforeAll(async () => {
  server = http.createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/plain" });
    response.flushHeaders();
    const timer = setTimeout(() => {
      bodyWrites++;
      response.end("BODY MUST NOT BE READ");
    }, 50);
    response.on("close", () => {
      closedBeforeBody = bodyWrites === 0;
      clearTimeout(timer);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("socket-port");
  transport.port = address.port;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

describe("question link body-discarding GET", () => {
  it("destroys a live local response at the status line before body bytes arrive", async () => {
    await expect(
      checkRepositoryLink(
        "https://example.com/question",
        "tech-interview-handbook",
        new Date("2026-10-05T12:00:00.000Z"),
        "GET",
      ),
    ).resolves.toMatchObject({
      status: "healthy",
      httpStatus: 200,
      reviewRequired: false,
    });
    await vi.waitFor(() => expect(closedBeforeBody).toBe(true));
    expect(bodyWrites).toBe(0);
  });
});
