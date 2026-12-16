/**
 * PII-safe shell boundary telemetry (prompt 29). An error boundary reports
 * only which shell failed and the framework's opaque digest. It never sends
 * the error message, stack, URL, query, email, or any request data, since
 * those can hold personal data or a magic-link token. The record goes to
 * the browser console only.
 */
export type ShellName = "public" | "member";

export type ShellErrorRecord = {
  event: "prepkit_shell_error";
  shell: ShellName;
  digest: string | null;
};

const DIGEST_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function shellErrorRecord(
  shell: ShellName,
  digest: unknown,
): ShellErrorRecord {
  return {
    event: "prepkit_shell_error",
    shell,
    digest:
      typeof digest === "string" && DIGEST_PATTERN.test(digest) ? digest : null,
  };
}

export function reportShellError(
  shell: ShellName,
  digest: unknown,
  sink: (record: ShellErrorRecord) => void = (record) =>
    console.error("[prepkit]", record),
): void {
  sink(shellErrorRecord(shell, digest));
}
