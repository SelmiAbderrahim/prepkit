/**
 * next-intl error policy. A lookup with no catalog entry renders its raw
 * dotted key (`prepkit.console.work.fields.publisher`), which a test can miss
 * when it only checks that a page renders. In tests and CI a missing message
 * therefore throws; in production the page keeps rendering with a fallback.
 *
 * The module has no next-intl import, so the server request config and the
 * client provider can share it without pulling in either entry point.
 */

type EnvSource = Record<string, string | undefined>;

/** The parts of next-intl's `IntlError` this policy reads. */
type MessageError = { code: string; message: string };

/** True in Vitest and in CI runs, where a missing message must fail. */
export function strictMessagesEnabled(
  source: EnvSource = process.env,
): boolean {
  const ci = source.CI?.trim().toLowerCase();
  return (
    source.NODE_ENV === "test" || Boolean(ci && ci !== "false" && ci !== "0")
  );
}

export class MissingMessageError extends Error {
  constructor(path: string, cause?: unknown) {
    super(`Missing translation: ${path}`, { cause });
    this.name = "MissingMessageError";
  }
}

const pathOf = (namespace: string | undefined, key: string) =>
  namespace ? `${namespace}.${key}` : key;

/**
 * Prompt 70 P0-3: production logs each distinct message error once per
 * process, not once per render, so one missing key on a busy page cannot
 * flood the log. The set is bounded; past the bound further errors are not
 * logged at all.
 */
const LOGGED_LIMIT = 500;
const logged = new Set<string>();

/** Test hook: forget which errors were already logged. */
export function resetMessageErrorLog() {
  logged.clear();
}

/**
 * A readable stand-in for a missing message: the English catalog text when
 * the caller can look it up (the server can), otherwise the last key segment
 * as words (`fields.publisher` → "Publisher"). Never the dotted path.
 */
export function readableFallback(
  path: string,
  lookup?: (path: string) => string | undefined,
): string {
  const english = lookup?.(path);
  if (english) return english;
  const leaf = path.split(".").pop() ?? path;
  const words = leaf
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return words ? words[0]?.toUpperCase() + words.slice(1) : leaf;
}

/** `onError` and `getMessageFallback` for a provider or request config. */
export function messageErrorHandlers(
  strict: boolean,
  options: { lookup?: (path: string) => string | undefined } = {},
) {
  return {
    onError(error: MessageError) {
      if (strict && error.code === "MISSING_MESSAGE")
        throw new MissingMessageError(
          error.message.replace(/^MISSING_MESSAGE: /, ""),
          error,
        );
      // Production keeps rendering; the log still reaches error reporting,
      // once per distinct error.
      const id = `${error.code}:${error.message}`;
      if (logged.has(id) || logged.size >= LOGGED_LIMIT) return;
      logged.add(id);
      console.error(error);
    },
    getMessageFallback({
      namespace,
      key,
      error,
    }: {
      namespace?: string;
      key: string;
      error: MessageError;
    }): string {
      const path = pathOf(namespace, key);
      if (error.code !== "MISSING_MESSAGE") return path;
      if (strict) throw new MissingMessageError(path, error);
      return readableFallback(path, options.lookup);
    },
  };
}
