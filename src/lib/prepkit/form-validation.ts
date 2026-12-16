/**
 * Prompt 62 SF.5: the pure half of PrepKit's form validation pattern,
 * extracted from the Submit-a-resource form. Pages describe each field's
 * rules here and render errors, the summary, and counters with the client
 * pieces in `src/components/prepkit/form-validation.tsx`.
 *
 * Messages are catalog keys chosen by the caller; nothing here produces
 * user-facing text.
 */

export type FieldErrors<F extends string> = Partial<Record<F, string>>;

export type LengthRule = {
  required?: boolean;
  /** Minimum length after trimming. */
  min?: number;
  /** Maximum length after trimming. */
  max?: number;
};

export type LengthProblem =
  | { kind: "required" }
  | { kind: "tooShort"; min: number }
  | { kind: "tooLong"; max: number };

/** Checks a text value against required, min, and max (trimmed length). */
export function checkLength(
  value: string,
  rule: LengthRule,
): LengthProblem | null {
  const length = value.trim().length;
  if (length === 0) return rule.required ? { kind: "required" } : null;
  if (rule.min !== undefined && length < rule.min)
    return { kind: "tooShort", min: rule.min };
  if (rule.max !== undefined && length > rule.max)
    return { kind: "tooLong", max: rule.max };
  return null;
}

/** An https URL without embedded credentials. */
export function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** A deliberately loose address shape; the server sends the real check. */
export function isEmailAddress(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function hasErrors<F extends string>(errors: FieldErrors<F>): boolean {
  return Object.values(errors).some(Boolean);
}

/** The first field in visual order that has an error. */
export function firstInvalidField<F extends string>(
  order: readonly F[],
  errors: FieldErrors<F>,
): F | undefined {
  return order.find((name) => Boolean(errors[name]));
}

/** Stable ids for a control and the text that describes it. */
export function fieldIds(base: string, name: string) {
  const control = `${base}-${name}`;
  return {
    control,
    hint: `${control}-hint`,
    error: `${control}-error`,
    counter: `${control}-counter`,
  };
}

/** Joins describing ids, dropping empty ones; undefined when none remain. */
export function describedBy(
  ...ids: Array<string | null | undefined | false>
): string | undefined {
  const joined = ids.filter(Boolean).join(" ");
  return joined || undefined;
}

/**
 * Where a live character count stands. `near` starts at the last 10% of
 * the limit (at least 10 characters) so a screen reader hears a warning
 * before the limit, not after every keystroke.
 */
export type CounterStage = "empty" | "short" | "ok" | "near" | "over";

export function counterStage(
  length: number,
  rule: { min?: number; max?: number },
): CounterStage {
  if (length === 0) return "empty";
  if (rule.max !== undefined) {
    if (length > rule.max) return "over";
    const margin = Math.max(10, Math.ceil(rule.max * 0.1));
    if (length >= rule.max - margin) return "near";
  }
  if (rule.min !== undefined && length < rule.min) return "short";
  return "ok";
}
