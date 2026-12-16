import { describe, expect, it, vi } from "vitest";

import { reportShellError, shellErrorRecord } from "./shell-telemetry";

describe("PII-safe shell telemetry", () => {
  it.each(["digest_123", "a-b", "x".repeat(64)])(
    "keeps safe digest %s",
    (digest) => {
      expect(shellErrorRecord("member", digest)).toEqual({
        event: "prepkit_shell_error",
        shell: "member",
        digest,
      });
    },
  );

  it.each([
    undefined,
    null,
    12,
    "",
    "has space",
    "x".repeat(65),
    "email@example.invalid",
  ])("drops unsafe digest %#", (digest) =>
    expect(shellErrorRecord("public", digest).digest).toBeNull(),
  );

  it("sends only the sanitized record to an injected sink", () => {
    const sink = vi.fn();
    reportShellError("member", "bad digest with PII", sink);
    expect(sink).toHaveBeenCalledWith({
      event: "prepkit_shell_error",
      shell: "member",
      digest: null,
    });
  });

  it("uses the sanitized console sink by default", () => {
    const sink = vi.spyOn(console, "error").mockImplementation(() => undefined);
    reportShellError("public", "safe-digest");
    expect(sink).toHaveBeenCalledWith("[prepkit]", {
      event: "prepkit_shell_error",
      shell: "public",
      digest: "safe-digest",
    });
    sink.mockRestore();
  });
});
