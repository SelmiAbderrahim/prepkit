"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import { PkButton } from "@/components/prepkit/button";
import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { guideDid, guideTarget } from "@/lib/prepkit/guide/entry";
import { memberApi, memberErrorCode } from "@/lib/prepkit/member-client";
import { typedBeforeHydration } from "@/lib/prepkit/typed-before-hydration";

import { pkControlClass } from "@/components/prepkit/field";
import {
  CharacterCounter,
  ErrorSummary,
  FieldError,
  RequiredMark,
  useFieldErrors,
} from "@/components/prepkit/form-validation";
import {
  checkLength,
  describedBy,
  fieldIds,
  isEmailAddress,
  isHttpsUrl,
} from "@/lib/prepkit/form-validation";
import { cn } from "@/lib/utils";
import {
  type SavedSubmission,
  rememberSubmission,
  statusHref,
} from "./submission-storage";

export type SubmitOption = { id: string; label: string };

type Draft = {
  url: string;
  title: string;
  type: string;
  categories: string[];
  description: string;
  publisher: string;
  difficulty: string;
  priceModel: "free" | "freemium" | "paid";
  original: boolean;
};

const EMPTY: Draft = {
  url: "",
  title: "",
  type: "",
  categories: [],
  description: "",
  publisher: "",
  difficulty: "unknown",
  priceModel: "free",
  original: false,
};

export const SUBMISSION_DRAFT_KEY = "prepkit:submission-draft:v1";
const EMAIL_KEY = "prepkit:submission-email:v1";
const MAX_DESCRIPTION = 500;
const MAX_TITLE = 200;
const MAX_CATEGORIES = 3;

type Field =
  | "url"
  | "title"
  | "type"
  | "description"
  | "publisher"
  | "original"
  | "email";
type Errors = Partial<Record<Field, string>>;
/** Visual order: the first invalid field in this list gets focus. */
const FIELD_ORDER: readonly Field[] = [
  "url",
  "title",
  "type",
  "description",
  "publisher",
  "original",
  "email",
];
const FIELD_LABEL: Record<Field, string> = {
  url: "urlLabel",
  title: "titleLabel",
  type: "typeLabel",
  description: "descriptionLabel",
  publisher: "publisherLabel",
  original: "originalLabel",
  email: "emailLabel",
};
type Hint =
  | { kind: "listing"; slug: string; title: string }
  | { kind: "in_review" }
  | { kind: "none" };
type Phase =
  | { step: "form" }
  | { step: "sending" }
  | {
      step: "verify";
      statusToken: string;
      title: string;
      busy: boolean;
      error: string | null;
      code: string;
    }
  | { step: "sent"; statusToken: string };

/**
 * Prompt 62 P1-32: a draft is worth keeping (and "restored") only when the
 * visitor entered something. Pre-set choices (level, price) alone are not
 * a draft, so an untouched form never claims to have restored one.
 */
export function hasDraftContent(draft: Partial<Draft>): boolean {
  return (
    ["url", "title", "description", "publisher"].some(
      (key) =>
        typeof draft[key as keyof Draft] === "string" &&
        (draft[key as keyof Draft] as string).trim() !== "",
    ) ||
    Boolean(draft.type) ||
    (Array.isArray(draft.categories) && draft.categories.length > 0) ||
    draft.original === true
  );
}

function readDraft(): Draft | null {
  try {
    const raw = window.localStorage.getItem(SUBMISSION_DRAFT_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<Draft>;
    const draft = {
      ...EMPTY,
      ...value,
      categories: Array.isArray(value.categories)
        ? value.categories
            .filter((item) => typeof item === "string")
            .slice(0, MAX_CATEGORIES)
        : [],
    };
    return hasDraftContent(draft) ? draft : null;
  } catch {
    return null;
  }
}

/**
 * Public submit-your-resource flow (prompt 41). No account is needed: the
 * visitor fills the form, sees duplicate hints early, and either confirms
 * with an emailed code or signs in first. The draft lives on this device
 * across sign-in, refresh, and errors; the server owns validation, the
 * duplicate check, rate limits, and the moderation state machine.
 */
export function SubmitForm({
  locale,
  signedIn,
  signInHref,
  options,
}: {
  locale: Locale;
  signedIn: boolean;
  signInHref: string;
  options: {
    types: SubmitOption[];
    categories: SubmitOption[];
    difficulties: SubmitOption[];
  };
}) {
  const t = useTranslations("prepkit.growth.submit");
  const id = useId();
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [email, setEmail] = useState("");
  const [restored, setRestored] = useState(false);
  const controlId = useCallback((name: Field) => `${id}-${name}`, [id]);
  const {
    errors,
    setErrors,
    clear: clearError,
    report,
    checkFormat,
  } = useFieldErrors(FIELD_ORDER, controlId);
  // Prompt 70 P3-8: format problems show on blur; "required" on submit.
  const urlProblem = (value: string) =>
    isHttpsUrl(value) ? undefined : t("invalidUrl");
  const lengthProblem = (max: number) => (value: string) =>
    checkLength(value, { required: false, max })?.kind === "tooLong"
      ? t("tooLong", { max })
      : undefined;
  const emailProblem = (value: string) =>
    isEmailAddress(value) ? undefined : t("invalidEmail");
  const [formError, setFormError] = useState<string | null>(null);
  // "Try again" only after a send was attempted and failed (offline, rate
  // limited, server); a validation summary keeps "Send for review".
  const [sendFailed, setSendFailed] = useState(false);
  const [hint, setHint] = useState<Hint>({ kind: "none" });
  const [checking, setChecking] = useState(false);
  const [phase, setPhase] = useState<Phase>({ step: "form" });
  const [copied, setCopied] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    const saved = readDraft();
    // Text typed before hydration is in the DOM, not in state. It is the
    // newest input, so it wins over a saved draft for the same field.
    const typed: Partial<Draft> = {};
    for (const key of ["url", "title", "description", "publisher"] as const) {
      const value = typedBeforeHydration(`${id}-${key}`);
      if (value) typed[key] = value;
    }
    if (saved || Object.keys(typed).length > 0) {
      setDraft((current) => ({ ...current, ...saved, ...typed }));
      setRestored(Boolean(saved));
    }
    const typedEmail = typedBeforeHydration(`${id}-email`);
    try {
      setEmail(typedEmail || (window.sessionStorage.getItem(EMAIL_KEY) ?? ""));
    } catch {
      // Storage refused; the field keeps what was typed, if anything.
      if (typedEmail) setEmail(typedEmail);
    }
  }, [id]);

  useEffect(() => {
    try {
      // An empty form is not stored, so the next visit restores nothing.
      if (hasDraftContent(draft))
        window.localStorage.setItem(
          SUBMISSION_DRAFT_KEY,
          JSON.stringify(draft),
        );
      else window.localStorage.removeItem(SUBMISSION_DRAFT_KEY);
    } catch {
      // Storage refused; the draft stays in memory for this visit.
    }
  }, [draft]);

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    if (!started.current) {
      started.current = true;
    }
    setDraft((current) => ({ ...current, [key]: value }));
    if ((FIELD_ORDER as readonly string[]).includes(key))
      clearError(key as Field);
  }

  function updateEmail(value: string) {
    setEmail(value);
    clearError("email");
    try {
      window.sessionStorage.setItem(EMAIL_KEY, value);
    } catch {
      // Memory only.
    }
  }

  async function checkDuplicate() {
    if (!isHttpsUrl(draft.url)) {
      setHint({ kind: "none" });
      return;
    }
    setChecking(true);
    try {
      setHint(
        await memberApi().submissions.duplicateHint.query({
          url: draft.url.trim(),
        }),
      );
    } catch {
      setHint({ kind: "none" });
    } finally {
      setChecking(false);
    }
  }

  function validate(): Errors {
    const next: Errors = {};
    const text = (value: string, max: number) => {
      const problem = checkLength(value, { required: true, max });
      if (!problem) return undefined;
      return problem.kind === "tooLong"
        ? t("tooLong", { max: problem.max })
        : t("required");
    };
    if (!draft.url.trim()) next.url = t("required");
    else if (!isHttpsUrl(draft.url)) next.url = t("invalidUrl");
    next.title = text(draft.title, MAX_TITLE);
    if (!draft.type) next.type = t("required");
    next.description = text(draft.description, MAX_DESCRIPTION);
    if (!draft.publisher.trim()) next.publisher = t("required");
    if (!draft.original) next.original = t("required");
    if (!signedIn && !email.trim()) next.email = t("required");
    else if (!signedIn && !isEmailAddress(email))
      next.email = t("invalidEmail");
    for (const name of FIELD_ORDER) if (!next[name]) delete next[name];
    return next;
  }

  function clearDraft() {
    setDraft(EMPTY);
    setErrors({});
    setHint({ kind: "none" });
    setRestored(false);
    try {
      window.localStorage.removeItem(SUBMISSION_DRAFT_KEY);
    } catch {
      // Nothing stored.
    }
  }

  /** "Discard draft": empty the form and start again at the first field. */
  function discardDraft() {
    clearDraft();
    requestAnimationFrame(() => document.getElementById(`${id}-url`)?.focus());
  }

  function finish(statusToken: string) {
    const saved: SavedSubmission = {
      token: statusToken,
      title: draft.title.trim(),
      createdAt: new Date().toISOString(),
    };
    rememberSubmission(saved);
    // Prompt 71 P7.3: the server accepted the submission.
    guideDid("submission-sent");
    try {
      window.localStorage.removeItem(SUBMISSION_DRAFT_KEY);
    } catch {
      // Nothing stored.
    }
    setPhase({ step: "sent", statusToken });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (phase.step === "sending") return;
    if (report(validate())) {
      setFormError(t("errorSummary"));
      setSendFailed(false);
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setFormError(t("offline"));
      setSendFailed(true);
      return;
    }
    setFormError(null);
    setSendFailed(false);
    setPhase({ step: "sending" });
    try {
      const result = await memberApi().submissions.create.mutate({
        listingKind: "free_with_badge",
        locale,
        ...(signedIn ? {} : { email: email.trim() }),
        proposal: {
          title: draft.title.trim(),
          description: draft.description.trim(),
          url: draft.url.trim(),
          publisherName: draft.publisher.trim(),
          type: draft.type,
          difficulty: draft.difficulty,
          priceModel: draft.priceModel,
          priceMinor: null,
          currency: null,
          disclosure: null,
          categories: draft.categories,
          tags: [],
          roles: [],
          languages: [],
          originalContentConfirmed: true,
        },
      });
      if (result.kind === "duplicate") {
        let found: Hint = { kind: "in_review" };
        try {
          found = await memberApi().submissions.duplicateHint.query({
            url: draft.url.trim(),
          });
        } catch {
          // Keep the generic "already under review" hint.
        }
        setHint(found.kind === "none" ? { kind: "in_review" } : found);
        setPhase({ step: "form" });
        return;
      }
      if (result.status === "draft") {
        setPhase({
          step: "verify",
          statusToken: result.statusToken,
          title: draft.title.trim(),
          busy: false,
          error: null,
          code: "",
        });
        return;
      }
      finish(result.statusToken);
    } catch (error) {
      const code = memberErrorCode(error);
      setSendFailed(code !== "BAD_REQUEST");
      setFormError(
        code === "TOO_MANY_REQUESTS"
          ? t("rateLimited")
          : code === "BAD_REQUEST"
            ? t("errorSummary")
            : code === null
              ? t("offline")
              : t("failed"),
      );
      setPhase({ step: "form" });
    }
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (phase.step !== "verify" || phase.busy) return;
    const code = phase.code.trim();
    if (code.length < 32) {
      setPhase({ ...phase, error: t("codeInvalid") });
      return;
    }
    setPhase({ ...phase, busy: true, error: null });
    try {
      await memberApi().submissions.verifyGuest.mutate({ token: code });
      finish(phase.statusToken);
    } catch (error) {
      const status = memberErrorCode(error);
      setPhase({
        ...phase,
        busy: false,
        error:
          status === "NOT_FOUND" || status === "BAD_REQUEST"
            ? t("codeInvalid")
            : status === null
              ? t("offline")
              : t("failed"),
      });
    }
  }

  async function copyStatus(token: string) {
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}${statusHref(locale, token)}`,
      );
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  if (phase.step === "sent") {
    return (
      <section
        aria-labelledby={`${id}-sent`}
        className="space-y-4"
        {...guideTarget("submit.sent")}
      >
        <h2
          id={`${id}-sent`}
          className="text-lg font-semibold text-pk-ink"
          tabIndex={-1}
        >
          {t("sentTitle")}
        </h2>
        <p role="status" className="text-pk-ink-muted">
          {t("sentBody")}
        </p>
        <p className="text-sm text-pk-ink-muted">{t("savedOnDevice")}</p>
        <div className="flex flex-wrap gap-3">
          <PkButton asChild>
            <a href={statusHref(locale, phase.statusToken)}>
              {t("statusLink")}
            </a>
          </PkButton>
          <PkButton
            type="button"
            variant="secondary"
            onClick={() => void copyStatus(phase.statusToken)}
          >
            {copied ? t("copied") : t("copyStatusLink")}
          </PkButton>
          <PkButton
            type="button"
            variant="ghost"
            onClick={() => {
              clearDraft();
              setPhase({ step: "form" });
            }}
          >
            {t("submitAnother")}
          </PkButton>
        </div>
      </section>
    );
  }

  if (phase.step === "verify") {
    return (
      <section aria-labelledby={`${id}-verify`} className="space-y-4">
        <h2 id={`${id}-verify`} className="text-lg font-semibold text-pk-ink">
          {t("verifyTitle")}
        </h2>
        <p className="text-pk-ink-muted">{t("verifyIntro")}</p>
        <form
          noValidate
          onSubmit={verify}
          className="space-y-3"
          aria-busy={phase.busy}
        >
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={`${id}-code`}
              className="text-sm font-medium text-pk-ink"
            >
              {t("codeLabel")}
            </label>
            <input
              id={`${id}-code`}
              name="code"
              autoComplete="one-time-code"
              dir="ltr"
              spellCheck={false}
              value={phase.code}
              onChange={(event) =>
                setPhase({ ...phase, code: event.target.value, error: null })
              }
              aria-invalid={phase.error ? true : undefined}
              aria-describedby={phase.error ? `${id}-code-error` : undefined}
              className={cn(pkControlClass, "font-mono")}
            />
            {phase.error ? (
              <p
                id={`${id}-code-error`}
                role="alert"
                className="text-sm font-medium text-pk-danger"
              >
                {phase.error}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-3">
            <PkButton type="submit" disabled={phase.busy}>
              {phase.busy ? t("verifying") : t("verify")}
            </PkButton>
            {/* Sending the same form again emails a fresh code. */}
            <PkButton
              type="button"
              variant="ghost"
              disabled={phase.busy}
              onClick={() => setPhase({ step: "form" })}
            >
              {t("backToForm")}
            </PkButton>
          </div>
        </form>
      </section>
    );
  }

  const duplicate = hint;
  const field = pkControlClass;
  const ids = (name: Field) => fieldIds(id, name);
  const describe = (name: Field, hintId?: string) =>
    describedBy(hintId, errors[name] && ids(name).error);
  const error = (name: Field) => (
    <FieldError id={ids(name).error} message={errors[name]} />
  );
  const summaryItems = FIELD_ORDER.filter((name) => errors[name]).map(
    (name) => ({ id: ids(name).control, label: t(FIELD_LABEL[name]) }),
  );

  return (
    <form
      noValidate
      onSubmit={submit}
      className="space-y-6"
      aria-busy={phase.step === "sending"}
    >
      {restored ? (
        <div
          className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-pk border border-pk-line bg-pk-sunken px-3 py-1 text-sm"
          data-draft-restored
        >
          <p role="status" className="text-pk-ink-muted">
            {t("draftRestored")}
          </p>
          <PkButton type="button" variant="ghost" onClick={discardDraft}>
            {t("discardDraft")}
          </PkButton>
        </div>
      ) : null}
      {/* P1-32: the required marker is explained once, here. */}
      <p className="text-sm text-pk-ink-muted" data-required-note>
        {t.rich("requiredNote", { mark: () => <RequiredMark /> })}
      </p>
      <ErrorSummary message={formError} items={summaryItems} />

      <div className="flex flex-col gap-1.5" {...guideTarget("submit.url")}>
        <label
          htmlFor={`${id}-url`}
          className="text-sm font-medium text-pk-ink"
        >
          {t("urlLabel")}
          <RequiredMark />
        </label>
        <p id={`${id}-url-hint`} className="text-xs text-pk-ink-muted">
          {t("urlHint")}
        </p>
        <input
          id={`${id}-url`}
          type="url"
          inputMode="url"
          dir="ltr"
          autoComplete="url"
          value={draft.url}
          onChange={(event) => update("url", event.target.value)}
          onBlur={() => {
            checkFormat("url", draft.url, urlProblem);
            void checkDuplicate();
          }}
          aria-invalid={errors.url ? true : undefined}
          aria-required
          aria-describedby={describe("url", `${id}-url-hint`)}
          className={field}
        />
        {error("url")}
        <div aria-live="polite" className="text-sm">
          {checking ? (
            <p className="text-pk-ink-muted">{t("checking")}</p>
          ) : duplicate.kind === "listing" ? (
            <p className="text-pk-ink">
              {t("duplicateListing", { title: duplicate.title })}{" "}
              <Link
                href={prefixLocale(`/listings/${duplicate.slug}`, locale)}
                className="text-pk-accent-text underline underline-offset-4"
              >
                {t("duplicateListingLink")}
              </Link>
            </p>
          ) : duplicate.kind === "in_review" ? (
            <p className="text-pk-ink">{t("duplicateReview")}</p>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-1.5" {...guideTarget("submit.title")}>
        <label
          htmlFor={`${id}-title`}
          className="text-sm font-medium text-pk-ink"
        >
          {t("titleLabel")}
          <RequiredMark />
        </label>
        <input
          id={`${id}-title`}
          value={draft.title}
          maxLength={MAX_TITLE}
          onChange={(event) => update("title", event.target.value)}
          onBlur={() =>
            checkFormat("title", draft.title, lengthProblem(MAX_TITLE))
          }
          aria-invalid={errors.title ? true : undefined}
          aria-required
          aria-describedby={describe("title")}
          className={field}
        />
        {error("title")}
      </div>

      <div className="grid gap-6 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={`${id}-type`}
            className="text-sm font-medium text-pk-ink"
          >
            {t("typeLabel")}
            <RequiredMark />
          </label>
          <select
            id={`${id}-type`}
            value={draft.type}
            onChange={(event) => update("type", event.target.value)}
            aria-invalid={errors.type ? true : undefined}
            aria-required
            aria-describedby={describe("type")}
            className={field}
          >
            <option value="">{t("typePlaceholder")}</option>
            {options.types.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
          {error("type")}
        </div>
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={`${id}-difficulty`}
            className="text-sm font-medium text-pk-ink"
          >
            {t("difficultyLabel")}
          </label>
          <select
            id={`${id}-difficulty`}
            value={draft.difficulty}
            onChange={(event) => update("difficulty", event.target.value)}
            className={field}
          >
            {options.difficulties.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <fieldset
        className="space-y-2"
        aria-describedby={`${id}-categories-hint`}
      >
        <legend className="text-sm font-medium text-pk-ink">
          {t("categoriesLegend")}
        </legend>
        <p id={`${id}-categories-hint`} className="text-xs text-pk-ink-muted">
          {t("categoriesHint")}
        </p>
        <div className="grid gap-1 sm:grid-cols-2">
          {options.categories.map((option) => {
            const checked = draft.categories.includes(option.id);
            return (
              <div key={option.id} className="flex min-h-11 items-center gap-3">
                <input
                  id={`${id}-category-${option.id}`}
                  type="checkbox"
                  checked={checked}
                  disabled={
                    !checked && draft.categories.length >= MAX_CATEGORIES
                  }
                  onChange={(event) =>
                    update(
                      "categories",
                      event.target.checked
                        ? [...draft.categories, option.id]
                        : draft.categories.filter((item) => item !== option.id),
                    )
                  }
                  className="size-5 accent-pk-accent"
                />
                <label
                  htmlFor={`${id}-category-${option.id}`}
                  className="-my-3 block cursor-pointer py-3 text-sm text-pk-ink"
                >
                  {option.label}
                </label>
              </div>
            );
          })}
        </div>
      </fieldset>

      <div className="flex flex-col gap-1.5">
        <label
          htmlFor={`${id}-description`}
          className="text-sm font-medium text-pk-ink"
        >
          {t("descriptionLabel")}
          <RequiredMark />
        </label>
        <p id={`${id}-description-hint`} className="text-xs text-pk-ink-muted">
          {t("descriptionHint")} {t("guidelines")}
        </p>
        <textarea
          id={`${id}-description`}
          rows={4}
          value={draft.description}
          maxLength={MAX_DESCRIPTION}
          onChange={(event) => update("description", event.target.value)}
          onBlur={() =>
            checkFormat(
              "description",
              draft.description,
              lengthProblem(MAX_DESCRIPTION),
            )
          }
          aria-invalid={errors.description ? true : undefined}
          aria-required
          aria-describedby={describe("description", `${id}-description-hint`)}
          className={`${field} py-2`}
        />
        <CharacterCounter
          id={ids("description").counter}
          length={draft.description.length}
          max={MAX_DESCRIPTION}
        />
        {error("description")}
      </div>

      <div className="grid gap-6 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={`${id}-publisher`}
            className="text-sm font-medium text-pk-ink"
          >
            {t("publisherLabel")}
            <RequiredMark />
          </label>
          <input
            id={`${id}-publisher`}
            value={draft.publisher}
            maxLength={200}
            onChange={(event) => update("publisher", event.target.value)}
            aria-invalid={errors.publisher ? true : undefined}
            aria-required
            aria-describedby={describe("publisher")}
            className={field}
          />
          {error("publisher")}
        </div>
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={`${id}-price`}
            className="text-sm font-medium text-pk-ink"
          >
            {t("priceLabel")}
          </label>
          <select
            id={`${id}-price`}
            value={draft.priceModel}
            onChange={(event) =>
              update("priceModel", event.target.value as Draft["priceModel"])
            }
            className={field}
          >
            <option value="free">{t("priceFree")}</option>
            <option value="freemium">{t("priceFreemium")}</option>
            <option value="paid">{t("pricePaid")}</option>
          </select>
        </div>
      </div>

      <div className="flex items-start gap-3">
        <input
          id={`${id}-original`}
          type="checkbox"
          checked={draft.original}
          onChange={(event) => update("original", event.target.checked)}
          aria-invalid={errors.original ? true : undefined}
          aria-required
          aria-describedby={describe("original")}
          className="mt-0.5 size-5 shrink-0 accent-pk-accent"
        />
        <div>
          <label
            htmlFor={`${id}-original`}
            className="-my-3 block cursor-pointer py-3 text-sm text-pk-ink"
          >
            {t("originalLabel")}
            <RequiredMark />
          </label>
          {error("original")}
        </div>
      </div>

      <section
        aria-labelledby={`${id}-contact`}
        className="space-y-3 rounded-pk border border-pk-line bg-pk-surface p-4"
      >
        <h2
          id={`${id}-contact`}
          className="text-base font-semibold text-pk-ink"
        >
          {t("contactTitle")}
        </h2>
        {signedIn ? (
          <p className="text-sm text-pk-ink-muted">{t("signedInAs")}</p>
        ) : (
          <>
            <p className="text-sm text-pk-ink-muted">{t("contactIntro")}</p>
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={`${id}-email`}
                className="text-sm font-medium text-pk-ink"
              >
                {t("emailLabel")}
                <RequiredMark />
              </label>
              <input
                id={`${id}-email`}
                type="email"
                inputMode="email"
                autoComplete="email"
                dir="ltr"
                value={email}
                onChange={(event) => updateEmail(event.target.value)}
                onBlur={() => checkFormat("email", email, emailProblem)}
                aria-invalid={errors.email ? true : undefined}
                aria-required
                aria-describedby={describe("email")}
                className={field}
              />
              {error("email")}
            </div>
            <Link
              href={signInHref}
              className="inline-flex min-h-11 min-w-11 items-center text-sm text-pk-accent-text underline underline-offset-4"
            >
              {t("signInInstead")}
            </Link>
          </>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <PkButton
          type="submit"
          disabled={phase.step === "sending"}
          {...guideTarget("submit.send")}
        >
          {phase.step === "sending"
            ? t("submitting")
            : formError && sendFailed
              ? t("retry")
              : t("submit")}
        </PkButton>
        <PkButton type="button" variant="ghost" onClick={clearDraft}>
          {t("clearDraft")}
        </PkButton>
        <p className="text-xs text-pk-ink-muted" aria-live="polite">
          {hasDraftContent(draft) ? t("draftSaved") : ""}
        </p>
      </div>
    </form>
  );
}
