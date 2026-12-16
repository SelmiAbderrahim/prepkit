import type { ErrorKey } from "@/lib/i18n/errors";
import { translateError } from "@/lib/i18n/errors";
import type { Context } from "../context";

/**
 * Lightweight test context factory. Tests pass a stubbed DB (or the real
 * one when running integration tests) and an optional session.
 *
 * The `t` translator always uses English so test assertions can compare
 * against the canonical English error text without locale plumbing.
 */
export function makeCtx(overrides: {
  db: Context["db"];
  session?: Context["session"];
  locale?: Context["locale"];
  ip?: Context["ip"];
}): Context {
  const locale = overrides.locale ?? "en";
  return {
    db: overrides.db,
    session: overrides.session ?? null,
    locale,
    t: (key: ErrorKey) => translateError(key, "en"),
    ip: overrides.ip ?? null,
  };
}
