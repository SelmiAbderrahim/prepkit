// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const { badgeResponse } = vi.hoisted(() => ({ badgeResponse: vi.fn() }));
vi.mock("@/server/prepkit/badge-image", () => ({ badgeResponse }));

import { GET, runtime } from "./route";

describe("badge image route", () => {
  it("delegates the exact request to the cache-safe renderer", () => {
    const expected = new Response("<svg/>", { status: 200 });
    badgeResponse.mockReturnValue(expected);
    const request = new Request(
      "http://localhost:3000/api/prepkit/badge?theme=dark&locale=ar",
    );
    expect(GET(request)).toBe(expected);
    expect(badgeResponse).toHaveBeenCalledWith(request);
    expect(runtime).toBe("nodejs");
  });
});
