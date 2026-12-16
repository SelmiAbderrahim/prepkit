import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createTRPCClient: vi.fn(() => ({ fixture: true })),
  httpBatchLink: vi.fn((value) => value),
}));

vi.mock("@trpc/client", () => mocks);
vi.mock("@/lib/trpc/url", () => ({
  getBaseUrl: () => "http://localhost:3000",
}));

import { memberApi, memberErrorCode, memberRequestId } from "./member-client";

describe("member client safety helpers", () => {
  beforeEach(() => vi.clearAllMocks());

  it("creates one same-origin tRPC client", () => {
    expect(memberApi()).toEqual({ fixture: true });
    expect(memberApi()).toEqual({ fixture: true });
    // Prompt 56 (PK55-001): private reads travel in a POST body.
    expect(mocks.httpBatchLink).toHaveBeenCalledWith({
      url: "http://localhost:3000/api/trpc",
      methodOverride: "POST",
    });
    expect(mocks.createTRPCClient).toHaveBeenCalledTimes(1);
  });

  it("extracts only typed tRPC codes and makes fresh request ids", () => {
    expect(memberErrorCode({ data: { code: "CONFLICT" } })).toBe("CONFLICT");
    expect(memberErrorCode({ data: { code: 37 } })).toBeNull();
    expect(memberErrorCode(null)).toBeNull();
    expect(memberRequestId()).toMatch(/^[0-9a-f-]{36}$/);
  });
});
