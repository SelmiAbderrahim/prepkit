// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ key: undefined as string | undefined }));
vi.mock("@/lib/env", () => ({
  env: {
    get PREPKIT_INDEXNOW_KEY() {
      return state.key;
    },
  },
}));

import { GET } from "./route";

describe("IndexNow ownership key route", () => {
  beforeEach(() => {
    state.key = undefined;
  });

  it("fails closed when no key is configured", async () => {
    const response = GET();
    expect(response.status).toBe(404);
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
    expect(await response.text()).toBe("");
  });

  it("serves only the configured key without caching", async () => {
    state.key = "synthetic-indexnow-key";
    const response = GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("synthetic-indexnow-key");
  });
});
