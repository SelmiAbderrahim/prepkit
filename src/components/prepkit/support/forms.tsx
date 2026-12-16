"use client";
import { PkButton } from "@/components/prepkit/button";
import { useToast } from "@/components/ui/toast";
import { type Locale, prefixLocale } from "@/lib/i18n/config";
import {
  type FieldErrors,
  type LengthProblem,
  type LengthRule,
  checkLength,
  describedBy,
  fieldIds,
} from "@/lib/prepkit/form-validation";
import {
  memberApi,
  memberErrorCode,
  memberRequestId,
} from "@/lib/prepkit/member-client";
import {
  SUPPORT_BODY_MAX,
  SUPPORT_CATEGORIES,
  SUPPORT_MESSAGE_MIN,
  SUPPORT_REPLY_MIN,
  SUPPORT_SUBJECT_MAX,
  SUPPORT_SUBJECT_MIN,
  supportCreate,
  supportReply,
} from "@/lib/prepkit/support";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useId, useState } from "react";
import {
  CharacterCounter,
  ErrorSummary,
  FieldError,
  RequiredMark,
  useFieldErrors,
} from "../form-validation";
import { type SupportLabels, supportFieldClass } from "./types";

type Draft = {
  requestId: string;
  subject: string;
  category: (typeof SUPPORT_CATEGORIES)[number];
  body: string;
};
type Field = "subject" | "body";
const NEW_ORDER: readonly Field[] = ["subject", "body"];
const REPLY_ORDER: readonly Field[] = ["body"];

function emptyDraft(): Draft {
  return {
    requestId: memberRequestId(),
    subject: "",
    category: "account",
    body: "",
  };
}

/**
 * Member support request and reply form (prompt 62 P1-20, SF.5). The
 * length rules come from the same constants as the server schemas, are
 * shown under each label before anything is typed, and are checked on
 * submit: per-field errors, a summary above the fields, and focus on the
 * first invalid field. A successful send toasts through the shared
 * ToastProvider placement (SF.6); a failed send stays in the summary with
 * the draft kept in this tab.
 */
export function SupportForm({
  mode,
  owner,
  locale,
  labels,
  email,
  publicId,
}: {
  mode: "new" | "member";
  owner: string;
  locale: Locale;
  labels: SupportLabels;
  email?: string;
  publicId?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const t = useTranslations("prepkit.support");
  const id = useId();
  const key = `prepkit.support:${owner}:${mode}:${publicId ?? "new"}`;
  const order = mode === "new" ? NEW_ORDER : REPLY_ORDER;
  const controlId = useCallback((name: Field) => `${id}-${name}`, [id]);
  const { errors, clear, report, checkFormat } = useFieldErrors(
    order,
    controlId,
  );
  const [draft, setDraft] = useState<Draft>({
    requestId: "",
    subject: "",
    category: "account",
    body: "",
  });
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const bodyMin = mode === "new" ? SUPPORT_MESSAGE_MIN : SUPPORT_REPLY_MIN;
  const rules: Record<Field, LengthRule> = {
    subject: {
      required: true,
      min: SUPPORT_SUBJECT_MIN,
      max: SUPPORT_SUBJECT_MAX,
    },
    body: { required: true, min: bodyMin, max: SUPPORT_BODY_MAX },
  };
  useEffect(() => {
    try {
      const saved = JSON.parse(
        sessionStorage.getItem(key) ?? "null",
      ) as Draft | null;
      if (
        saved &&
        typeof saved.body === "string" &&
        typeof saved.subject === "string" &&
        SUPPORT_CATEGORIES.includes(saved.category) &&
        typeof saved.requestId === "string"
      )
        setDraft(saved);
      else setDraft(emptyDraft());
    } catch {
      setDraft(emptyDraft());
    }
    setReady(true);
  }, [key]);
  const update = (patch: Partial<Draft>) => {
    const next = { ...draft, ...patch, requestId: memberRequestId() };
    setDraft(next);
    if (patch.subject !== undefined) clear("subject");
    if (patch.body !== undefined) clear("body");
    try {
      sessionStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* Browser storage may be disabled; in-memory retry still works. */
    }
  };
  const problemText = (problem: LengthProblem) =>
    problem.kind === "required"
      ? t("fieldErrors.required")
      : problem.kind === "tooShort"
        ? t("fieldErrors.tooShort", { min: problem.min })
        : t("fieldErrors.tooLong", { max: problem.max });
  // Prompt 70 P3-8: a too-short or too-long field shows on blur; an empty
  // one waits for submit.
  const formatProblem = (name: Field) => (value: string) => {
    const problem = checkLength(value, rules[name]);
    return problem && problem.kind !== "required"
      ? problemText(problem)
      : undefined;
  };
  const validate = (): FieldErrors<Field> => {
    const found: FieldErrors<Field> = {};
    for (const name of order) {
      const problem = checkLength(draft[name], rules[name]);
      if (problem) found[name] = problemText(problem);
    }
    return found;
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending || !ready) return;
    if (report(validate())) {
      setFormError(t("errorSummary"));
      return;
    }
    // The shared length rules passed; the schema still has the last word
    // (control characters, ids), so a refusal here is a form error.
    const parsed =
      mode === "new"
        ? supportCreate.safeParse({ ...draft, locale })
        : supportReply.safeParse({
            requestId: draft.requestId,
            publicId,
            body: draft.body,
          });
    if (!parsed.success) {
      setFormError(labels.failed);
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setFormError(t("offline"));
      return;
    }
    setFormError(null);
    setPending(true);
    try {
      sessionStorage.setItem(key, JSON.stringify(draft));
    } catch {}
    try {
      const api = memberApi().support;
      const result =
        mode === "new"
          ? await api.create.mutate({ ...draft, locale })
          : await api.memberReply.mutate({
              requestId: draft.requestId,
              publicId: publicId ?? "",
              body: draft.body,
            });
      try {
        sessionStorage.removeItem(key);
      } catch {}
      setDraft(emptyDraft());
      toast(labels.saved);
      if (mode === "new")
        router.push(prefixLocale(`/member/support/${result.publicId}`, locale));
      router.refresh();
    } catch (error) {
      const code = memberErrorCode(error);
      setFormError(
        code === null
          ? t("offline")
          : ["TOO_MANY_REQUESTS", "CONFLICT"].includes(code) &&
              error instanceof Error
            ? error.message
            : labels.failed,
      );
    } finally {
      setPending(false);
    }
  };
  const ids = (name: Field) => fieldIds(id, name);
  const summaryItems = order
    .filter((name) => errors[name])
    .map((name) => ({
      id: ids(name).control,
      label:
        name === "subject"
          ? labels.subject
          : mode === "new"
            ? labels.message
            : labels.reply,
    }));
  const label = "text-sm font-medium text-pk-ink";
  const hint = "text-xs text-pk-ink-muted";
  return (
    <form
      onSubmit={submit}
      noValidate
      aria-busy={pending}
      className="flex max-w-2xl flex-col gap-4 rounded-pk border border-pk-line bg-pk-surface p-5"
    >
      <p className="text-sm text-pk-ink-muted" data-required-note>
        {t.rich("requiredNote", { mark: () => <RequiredMark /> })}
      </p>
      <ErrorSummary message={formError} items={summaryItems} />
      <fieldset disabled={pending || !ready} className="flex flex-col gap-4">
        {mode === "new" && (
          <>
            <div className="flex flex-col gap-1.5">
              <label className={label} htmlFor={`${id}-category`}>
                {labels.category}
              </label>
              <select
                id={`${id}-category`}
                className={supportFieldClass}
                value={draft.category}
                onChange={(e) =>
                  update({ category: e.target.value as Draft["category"] })
                }
              >
                {SUPPORT_CATEGORIES.map((value) => (
                  <option key={value} value={value}>
                    {labels.categories[value]}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className={label} htmlFor={ids("subject").control}>
                {labels.subject}
                <RequiredMark />
              </label>
              <p id={ids("subject").hint} className={hint}>
                {t("rules.subject", {
                  min: SUPPORT_SUBJECT_MIN,
                  max: SUPPORT_SUBJECT_MAX,
                })}
              </p>
              <input
                id={ids("subject").control}
                className={supportFieldClass}
                value={draft.subject}
                maxLength={SUPPORT_SUBJECT_MAX}
                aria-required
                aria-invalid={errors.subject ? true : undefined}
                aria-describedby={describedBy(
                  ids("subject").hint,
                  ids("subject").counter,
                  errors.subject && ids("subject").error,
                )}
                onChange={(e) => update({ subject: e.target.value })}
                onBlur={() =>
                  checkFormat(
                    "subject",
                    draft.subject,
                    formatProblem("subject"),
                  )
                }
              />
              <CharacterCounter
                id={ids("subject").counter}
                length={draft.subject.trim().length}
                min={SUPPORT_SUBJECT_MIN}
                max={SUPPORT_SUBJECT_MAX}
              />
              <FieldError id={ids("subject").error} message={errors.subject} />
            </div>
          </>
        )}
        <div className="flex flex-col gap-1.5">
          <label className={label} htmlFor={ids("body").control}>
            {mode === "new" ? labels.message : labels.reply}
            <RequiredMark />
          </label>
          <p id={ids("body").hint} className={hint}>
            {mode === "new"
              ? t("rules.message", {
                  min: SUPPORT_MESSAGE_MIN,
                  max: SUPPORT_BODY_MAX,
                })
              : t("rules.reply", { max: SUPPORT_BODY_MAX })}
          </p>
          <textarea
            id={ids("body").control}
            className={`${supportFieldClass} min-h-40`}
            value={draft.body}
            maxLength={SUPPORT_BODY_MAX}
            aria-required
            aria-invalid={errors.body ? true : undefined}
            aria-describedby={describedBy(
              ids("body").hint,
              ids("body").counter,
              errors.body && ids("body").error,
            )}
            onChange={(e) => update({ body: e.target.value })}
            onBlur={() =>
              checkFormat("body", draft.body, formatProblem("body"))
            }
          />
          <CharacterCounter
            id={ids("body").counter}
            length={draft.body.trim().length}
            min={mode === "new" ? SUPPORT_MESSAGE_MIN : undefined}
            max={SUPPORT_BODY_MAX}
          />
          <FieldError id={ids("body").error} message={errors.body} />
        </div>
        {email && (
          <p className="text-sm text-pk-ink-muted" data-reply-to>
            {t.rich("replyingTo", {
              address: email,
              email: (chunks) => (
                <bdi dir="ltr" className="text-pk-ink">
                  {chunks}
                </bdi>
              ),
            })}
          </p>
        )}
        <PkButton
          type="submit"
          className="self-start"
          disabled={pending || !ready}
          aria-busy={pending}
        >
          {pending
            ? labels.saving
            : mode === "new"
              ? labels.send
              : labels.sendReply}
        </PkButton>
      </fieldset>
    </form>
  );
}
export function ResolveSupport({
  publicId,
  labels,
}: { publicId: string; labels: SupportLabels }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [requestId] = useState(memberRequestId);
  return (
    <div>
      <PkButton
        variant="secondary"
        disabled={pending}
        onClick={async () => {
          setPending(true);
          setError("");
          try {
            await memberApi().support.resolve.mutate({ publicId, requestId });
            router.refresh();
          } catch {
            setError(labels.failed);
          } finally {
            setPending(false);
          }
        }}
      >
        {labels.resolve}
      </PkButton>
      <p role="alert">{error}</p>
    </div>
  );
}
