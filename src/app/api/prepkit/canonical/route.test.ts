// @vitest-environment node
import { describe, expect, it } from "vitest";

import { PREPKIT_PATH_HEADER } from "@/lib/prepkit/request-path";
import { GET } from "./route";

describe("canonical host redirect route", () => {
  it.each([null, "relative", "//attacker.invalid/path"])(
    "rejects an unsafe forwarded path: %s",
    (path) => {
      const headers = new Headers();
      if (path) headers.set(PREPKIT_PATH_HEADER, path);
      expect(
        GET(new Request("http://internal.invalid", { headers })).status,
      ).toBe(404);
    },
  );

  it("normalizes case and trailing slashes on the configured canonical origin", () => {
    const headers = new Headers({
      [PREPKIT_PATH_HEADER]: "/EN/LISTINGS/RENAMED/?q=one",
    });
    const response = GET(new Request("http://internal.invalid", { headers }));
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/en/listings/renamed?q=one",
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
