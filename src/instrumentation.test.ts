import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `register()` is the server's one startup hook: it refuses to run a
 * production server on an invalid environment, on the Node runtime only.
 */

const assertProductionEnv = vi.fn();
vi.mock("@/lib/env", () => ({
  assertProductionEnv: (source: unknown) => assertProductionEnv(source),
}));

const ORIGINAL_RUNTIME = process.env.NEXT_RUNTIME;

beforeEach(() => {
  assertProductionEnv.mockReset();
  process.env.NEXT_RUNTIME = ORIGINAL_RUNTIME;
});

describe("register", () => {
  it("does nothing on a non-node runtime", async () => {
    process.env.NEXT_RUNTIME = "edge";
    const { register } = await import("./instrumentation");
    await register();
    expect(assertProductionEnv).not.toHaveBeenCalled();
  });

  it("exits with status 1 when the production environment is refused (V.5)", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    assertProductionEnv.mockImplementation(() => {
      throw new Error(
        "Invalid production environment:\n  - missing operator legal facts: PREPKIT_LEGAL_REGISTRATION",
      );
    });
    const exit = vi
      .spyOn(process, "exit")
      .mockImplementation((() => undefined) as never);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { register } = await import("./instrumentation");
    await register();
    expect(exit).toHaveBeenCalledWith(1);
    expect(log.mock.calls[0]?.[0]).toContain("PREPKIT_LEGAL_REGISTRATION");
    exit.mockRestore();
    log.mockRestore();
  });

  it("keeps running when the environment passes", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    const exit = vi
      .spyOn(process, "exit")
      .mockImplementation((() => undefined) as never);
    const { register } = await import("./instrumentation");
    await register();
    expect(assertProductionEnv).toHaveBeenCalledWith(process.env);
    expect(exit).not.toHaveBeenCalled();
    exit.mockRestore();
  });
});
