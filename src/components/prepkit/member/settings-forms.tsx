"use client";

import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import { PkButton } from "@/components/prepkit/button";
import { PkCheckbox, pkSelectClass } from "@/components/prepkit/choice";
import { pkControlClass } from "@/components/prepkit/field";
import { PkStatusSlot } from "@/components/prepkit/status-slot";
import { type Locale, isLocale, prefixLocale } from "@/lib/i18n/config";
import { writeLocaleCookie } from "@/lib/i18n/locale-preference";
import { describedBy } from "@/lib/prepkit/form-validation";
import {
  ACCOUNT_NAME_MAX_LENGTH,
  type AccountPreferences,
} from "@/lib/prepkit/member-area";
import {
  memberApi,
  memberErrorCode,
  memberRequestId,
} from "@/lib/prepkit/member-client";
import { cn } from "@/lib/utils";

/**
 * Account settings leaf (prompt 37, one form since prompt 62 P2-6). It
 * saves through the `account.*` procedures, which take the member from the
 * session. Role and plan never appear here.
 */

export type SaveLabels = {
  save: string;
  saving: string;
  saved: string;
  offline: string;
  failed: string;
};

type Status =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved" }
  | { kind: "error"; text: string };

function errorText(error: unknown, labels: SaveLabels): string {
  const code = memberErrorCode(error);
  if (code === null) return labels.offline;
  if (
    (code === "BAD_REQUEST" || code === "TOO_MANY_REQUESTS") &&
    error instanceof Error &&
    error.message
  ) {
    return error.message;
  }
  return labels.failed;
}

const fieldClass = cn(pkControlClass, "sm:max-w-sm");
const cardClass =
  "flex flex-col gap-4 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm";

export type SettingsLabels = SaveLabels & {
  accountHeading: string;
  preferencesHeading: string;
  name: string;
  nameHint: string;
  language: string;
  languageHint: string;
  languageUnset: string;
  emailsLegend: string;
  emailsHint: string;
  newsletter: string;
  newsletterHint: string;
  submissionEmails: string;
  /** Shown while nothing has changed, so the disabled Save explains itself. */
  noChanges: string;
};

type Values = {
  name: string;
  locale: Locale | "";
  newsletter: boolean;
  submissionEmails: boolean;
};

/**
 * Prompt 62 P2-6: one form and one Save for the account and preference
 * settings. Save stays disabled until a value differs from what was last
 * saved, then sends only the parts that changed (`account.updateProfile`,
 * `account.updatePreferences`, both scoped to the session member). Its
 * result shows in the fixed-size status slot (SF.11), so nothing moves.
 * The theme applies at once and lives outside this form.
 */
export function SettingsForm({
  locale,
  initialName,
  initial,
  localeOptions,
  accountDetails,
  labels,
}: {
  locale: Locale;
  initialName: string;
  initial: AccountPreferences;
  localeOptions: { value: Locale; label: string; dir: "ltr" | "rtl" }[];
  /** Read-only account facts (the sign-in email) rendered by the server. */
  accountDetails?: ReactNode;
  labels: SettingsLabels;
}) {
  const id = useId();
  const start: Values = {
    name: initialName,
    locale: initial.locale ?? "",
    newsletter: initial.newsletterOptIn,
    submissionEmails: initial.submissionEmails,
  };
  const [saved, setSaved] = useState<Values>(start);
  const [values, setValues] = useState<Values>(start);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const nameChanged = values.name !== saved.name;
  const preferencesChanged =
    values.locale !== saved.locale ||
    values.newsletter !== saved.newsletter ||
    values.submissionEmails !== saved.submissionEmails;
  const dirty = nameChanged || preferencesChanged;
  const saving = status.kind === "saving";

  // Anything typed or ticked before hydration is in the DOM, not in state:
  // adopt it once on mount so it is neither lost nor left unsaveable.
  const form = useRef<HTMLFormElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: mount only.
  useEffect(() => {
    const fields = form.current?.elements;
    if (!fields) return;
    const read = (name: string) =>
      fields.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
    const name = read("name");
    const language = read("locale");
    const newsletter = read("newsletter") as HTMLInputElement | null;
    const submissions = read("submissionEmails") as HTMLInputElement | null;
    const patch: Partial<Values> = {};
    if (name && name.value !== start.name) patch.name = name.value;
    if (language && language.value !== start.locale)
      patch.locale = isLocale(language.value) ? language.value : "";
    if (newsletter && newsletter.checked !== start.newsletter)
      patch.newsletter = newsletter.checked;
    if (submissions && submissions.checked !== start.submissionEmails)
      patch.submissionEmails = submissions.checked;
    if (Object.keys(patch).length > 0)
      setValues((current) => ({ ...current, ...patch }));
  }, []);

  const change = (patch: Partial<Values>) => {
    setValues((current) => ({ ...current, ...patch }));
    if (!saving) setStatus({ kind: "idle" });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || !dirty) return;
    setStatus({ kind: "saving" });
    try {
      if (nameChanged) {
        const result = await memberApi().account.updateProfile.mutate({
          name: values.name,
          requestId: memberRequestId(),
        });
        setValues((current) => ({ ...current, name: result.name }));
        setSaved((current) => ({ ...current, name: result.name }));
      }
      if (preferencesChanged) {
        const result = await memberApi().account.updatePreferences.mutate({
          locale: values.locale === "" ? null : values.locale,
          newsletterOptIn: values.newsletter,
          submissionEmails: values.submissionEmails,
          requestId: memberRequestId(),
        });
        // P1-1: the profile locale leads, and this device's cookie follows
        // it ("No preference" clears it, so bare URLs use the browser).
        writeLocaleCookie(
          result.locale && isLocale(result.locale) ? result.locale : null,
        );
        // A new language opens this page in that language.
        if (
          result.locale &&
          isLocale(result.locale) &&
          result.locale !== locale
        ) {
          window.location.assign(
            prefixLocale("/member/settings?saved=preferences", result.locale),
          );
          return;
        }
        setSaved((current) => ({
          ...current,
          locale: values.locale,
          newsletter: values.newsletter,
          submissionEmails: values.submissionEmails,
        }));
      }
      setStatus({ kind: "saved" });
    } catch (error) {
      setStatus({ kind: "error", text: errorText(error, labels) });
    }
  };

  const hint = "text-xs text-pk-ink-muted";
  return (
    <form
      ref={form}
      onSubmit={submit}
      className="flex flex-col gap-6"
      noValidate
      aria-busy={saving}
      data-settings-form
    >
      <section aria-labelledby={`${id}-account`} className={cardClass}>
        <h2
          id={`${id}-account`}
          className="text-base font-semibold text-pk-ink"
        >
          {labels.accountHeading}
        </h2>
        {accountDetails}
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={`${id}-name`}
            className="text-sm font-medium text-pk-ink"
          >
            {labels.name}
          </label>
          <input
            id={`${id}-name`}
            name="name"
            autoComplete="name"
            value={values.name}
            maxLength={ACCOUNT_NAME_MAX_LENGTH}
            onChange={(event) => change({ name: event.target.value })}
            aria-describedby={`${id}-name-hint`}
            className={fieldClass}
          />
          <p id={`${id}-name-hint`} className={hint}>
            {labels.nameHint}
          </p>
        </div>
      </section>

      <section aria-labelledby={`${id}-preferences`} className={cardClass}>
        <h2
          id={`${id}-preferences`}
          className="text-base font-semibold text-pk-ink"
        >
          {labels.preferencesHeading}
        </h2>
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={`${id}-locale`}
            className="text-sm font-medium text-pk-ink"
          >
            {labels.language}
          </label>
          <select
            id={`${id}-locale`}
            name="locale"
            value={values.locale}
            onChange={(event) => {
              const value = event.target.value;
              change({ locale: isLocale(value) ? value : "" });
            }}
            aria-describedby={`${id}-locale-hint`}
            className={cn(pkSelectClass, "sm:max-w-sm")}
          >
            <option value="">{labels.languageUnset}</option>
            {localeOptions.map((option) => (
              <option
                key={option.value}
                value={option.value}
                lang={option.value}
                dir={option.dir}
              >
                {option.label}
              </option>
            ))}
          </select>
          <p id={`${id}-locale-hint`} className={hint}>
            {labels.languageHint}
          </p>
        </div>
        {/* P2-6: what is always sent applies to the whole group. */}
        <fieldset
          className="flex flex-col"
          aria-describedby={`${id}-emails-hint`}
        >
          <legend className="text-sm font-medium text-pk-ink">
            {labels.emailsLegend}
          </legend>
          <p id={`${id}-emails-hint`} className={cn(hint, "mt-1")}>
            {labels.emailsHint}
          </p>
          <PkCheckbox
            id={`${id}-newsletter`}
            name="newsletter"
            checked={values.newsletter}
            onChange={(event) => change({ newsletter: event.target.checked })}
            label={labels.newsletter}
            hint={labels.newsletterHint}
          />
          <PkCheckbox
            id={`${id}-submissions`}
            name="submissionEmails"
            checked={values.submissionEmails}
            onChange={(event) =>
              change({ submissionEmails: event.target.checked })
            }
            label={labels.submissionEmails}
          />
        </fieldset>
      </section>

      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-3">
          <PkButton
            type="submit"
            disabled={!dirty || saving}
            aria-busy={saving}
            aria-describedby={describedBy(
              `${id}-status`,
              !dirty && status.kind === "idle" && `${id}-unchanged`,
            )}
          >
            {saving ? labels.saving : labels.save}
          </PkButton>
          <span id={`${id}-status`} className="min-w-0 flex-1">
            <PkStatusSlot
              wrap
              state={status.kind}
              savedMessage={labels.saved}
              errorMessage={status.kind === "error" ? status.text : undefined}
            />
          </span>
        </div>
        {/* Reserved line: the reason appears and goes without a shift. */}
        <p id={`${id}-unchanged`} className="min-h-5 text-sm text-pk-ink-muted">
          {!dirty && status.kind === "idle" ? labels.noChanges : ""}
        </p>
      </div>
    </form>
  );
}
