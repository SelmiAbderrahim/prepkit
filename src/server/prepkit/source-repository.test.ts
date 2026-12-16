// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ url: undefined as string | undefined }));

vi.mock("@/lib/env", () => ({
  env: {
    get PREPKIT_SOURCE_REPOSITORY_URL() {
      return mocks.url;
    },
  },
}));
// Run the cached reader directly; Next's data cache is not part of the test.
vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
}));

import { githubSlug, sourceRepository } from "./source-repository";

const fetchMock = vi.fn();

beforeEach(() => {
  mocks.url = undefined;
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("source repository link data", () => {
  it.each([
    ["https://github.com/prepkit/prepkit", "prepkit/prepkit"],
    ["https://github.com/prepkit/prepkit.git", "prepkit/prepkit"],
    ["https://github.com/prepkit/prep.kit/", "prepkit/prep.kit"],
    ["http://github.com/prepkit/prepkit", null],
    ["https://gitlab.com/prepkit/prepkit", null],
    ["https://github.com/prepkit", null],
    ["https://github.com/prepkit/prepkit/tree/main", null],
    ["not a url", null],
  ])("parses %s", (url, slug) => {
    expect(githubSlug(url)).toBe(slug);
  });

  it("renders nothing until the operator configures a repository", async () => {
    expect(await sourceRepository()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("links a non-GitHub host without a star count", async () => {
    mocks.url = "https://code.example/prepkit";
    expect(await sourceRepository()).toEqual({
      url: "https://code.example/prepkit",
      github: null,
      stars: null,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads the real star count from GitHub", async () => {
    mocks.url = "https://github.com/prepkit/prepkit";
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ stargazers_count: 1234 }), { status: 200 }),
    );
    expect(await sourceRepository()).toEqual({
      url: "https://github.com/prepkit/prepkit",
      github: "prepkit/prepkit",
      stars: 1234,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.github.com/repos/prepkit/prepkit",
      expect.objectContaining({ cache: "no-store" }),
    );
  });

  it("reads the repository's real last update timestamp from GitHub", async () => {
    mocks.url = "https://github.com/prepkit/prepkit";
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          stargazers_count: 0,
          pushed_at: "2026-09-29T12:00:00Z",
        }),
        { status: 200 },
      ),
    );
    expect(await sourceRepository()).toMatchObject({
      stars: 0,
      updatedAt: "2026-09-29T12:00:00.000Z",
    });
  });

  it.each([
    ["an error status", () => new Response("{}", { status: 403 })],
    [
      "a malformed count",
      () =>
        new Response(JSON.stringify({ stargazers_count: "many" }), {
          status: 200,
        }),
    ],
  ])("drops the count on %s", async (_label, response) => {
    mocks.url = "https://github.com/prepkit/prepkit";
    fetchMock.mockResolvedValue(response());
    expect((await sourceRepository())?.stars).toBeNull();
  });

  it("drops the count when GitHub is unreachable", async () => {
    mocks.url = "https://github.com/prepkit/prepkit";
    fetchMock.mockRejectedValue(new Error("timeout"));
    expect((await sourceRepository())?.stars).toBeNull();
  });
});
