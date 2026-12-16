"use client";

import { Flag } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";

import { PkButton } from "@/components/prepkit/button";
import { CharacterCounter } from "@/components/prepkit/form-validation";
import type { Locale } from "@/lib/i18n/config";
import {
  PREPKIT_STORAGE_PREFIX,
  containsSecretShape,
} from "@/lib/prepkit/anonymous-state";
import {
  ITEM_REPORT_DETAILS_MAX,
  type ItemReportReason,
  type ItemReportTarget,
  reportDetailsRequired,
  reportReasonsFor,
} from "@/lib/prepkit/item-reports";
import {
  classifyActionError,
  isOffline,
  newRequestId,
} from "@/lib/prepkit/member-action-errors";
import { trpc } from "@/lib/trpc/client";

import {
  ActionMessage,
  type ActionNotice,
  useStateText,
} from "./action-message";
import { useMemberMode, useSignInHref } from "./use-member";

type Draft = { reason: ItemReportReason; details: string; requestId: string };

const REOPEN_PARAM = "report";

function draftKey(targetType: ItemReportTarget, targetId: string) {
  return `${PREPKIT_STORAGE_PREFIX}report.v1.${targetType}.${targetId}`;
}

function readDraft(key: string): Draft | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<Draft>;
    return typeof value.reason === "string" &&
      typeof value.details === "string" &&
      typeof value.requestId === "string"
      ? (value as Draft)
      : null;
  } catch {
    return null;
  }
}

function writeDraft(key: string, draft: Draft | null) {
  try {
    if (!draft || containsSecretShape(draft.details))
      window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // The note stays in memory when storage is blocked.
  }
}

/**
 * Report a problem or suggest an edit for the item on this page. The form
 * names the item for the member, keeps the note in this tab while a guest
 * signs in, and asks for sign-in only at the moment of sending. A sent
 * report goes to moderation through `submissions.report`; it never edits
 * the item.
 */
export function ReportEntry({
  locale,
  targetType,
  targetId,
  title,
  inline = false,
}: {
  locale: Locale;
  targetType: ItemReportTarget;
  targetId: string;
  title: string;
  /** Underlined text trigger for a callout's inline link row. */
  inline?: boolean;
}) {
  const t = useTranslations("prepkit.detail.actions.report");
  const stateText = useStateText();
  const mode = useMemberMode();
  const signInHref = useSignInHref(locale, { [REOPEN_PARAM]: "1" });
  const key = draftKey(targetType, targetId);
  const reasons = reportReasonsFor(targetType);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => ({
    reason: reasons[0] as ItemReportReason,
    details: "",
    requestId: newRequestId("report"),
  }));
  const [invalid, setInvalid] = useState(false);
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [sent, setSent] = useState(false);
  const mutation = trpc.submissions.report.useMutation();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const id = useId();

  useEffect(() => {
    const saved = readDraft(key);
    if (saved) setDraft(saved);
    const url = new URL(window.location.href);
    if (url.searchParams.get(REOPEN_PARAM) === "1") {
      setOpen(true);
      url.searchParams.delete(REOPEN_PARAM);
      window.history.replaceState(null, "", `${url.pathname}${url.search}`);
    }
  }, [key]);

  useEffect(() => {
    if (open) headingRef.current?.focus();
  }, [open]);

  function update(next: Partial<Draft>) {
    const value = { ...draft, ...next };
    setDraft(value);
    writeDraft(key, value);
    if (next.details?.trim() || next.reason) setInvalid(false);
  }

  // Prompt 70 P2-8: the server rule, shared (`reportDetailsRequired`).
  const needDetails = reportDetailsRequired(draft.reason);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (needDetails && !draft.details.trim()) {
      setInvalid(true);
      return;
    }
    if (mode !== "member") {
      writeDraft(key, draft);
      window.location.assign(signInHref);
      return;
    }
    if (isOffline()) {
      setNotice({
        tone: "error",
        kind: "offline",
        text: stateText("offline", ""),
      });
      return;
    }
    setNotice(null);
    mutation.mutate(
      {
        targetType,
        targetId,
        reason: draft.reason,
        details: draft.details.trim(),
        locale,
        requestId: draft.requestId,
      },
      {
        onSuccess: () => {
          writeDraft(key, null);
          setSent(true);
          setNotice({ tone: "ok", text: t("sent") });
        },
        onError: (error) => {
          const kind = classifyActionError(error);
          // A conflict means this request ID was used for other text; the
          // next attempt gets a fresh ID and keeps the note.
          if (kind === "conflict")
            update({ requestId: newRequestId("report") });
          setNotice({
            tone: "error",
            kind,
            text: stateText(kind, t("failed")),
          });
        },
      },
    );
  }

  function startAnother() {
    const fresh: Draft = {
      reason: reasons[0] as ItemReportReason,
      details: "",
      requestId: newRequestId("report"),
    };
    setDraft(fresh);
    setSent(false);
    setNotice(null);
  }

  if (!open) {
    return (
      <PkButton
        type="button"
        variant="ghost"
        className={
          inline
            ? "min-w-0 px-0 text-pk-ink underline underline-offset-4 hover:bg-transparent hover:text-pk-accent-text active:bg-transparent"
            : undefined
        }
        aria-expanded={false}
        aria-controls={`${id}-form`}
        onClick={() => setOpen(true)}
      >
        <Flag aria-hidden />
        {t("open")}
      </PkButton>
    );
  }

  return (
    <section
      id={`${id}-form`}
      aria-labelledby={`${id}-title`}
      className="flex w-full flex-col gap-3 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm"
    >
      <h2
        id={`${id}-title`}
        ref={headingRef}
        tabIndex={-1}
        className="text-base font-semibold text-pk-ink outline-none"
      >
        {t("open")}
      </h2>
      <p className="text-sm text-pk-ink">{t("about", { title })}</p>
      <p className="text-sm text-pk-ink-muted">{t("intro")}</p>
      {sent ? (
        <div className="flex flex-wrap items-center gap-3">
          <ActionMessage notice={notice} />
          <PkButton type="button" variant="secondary" onClick={startAnother}>
            {t("another")}
          </PkButton>
          <PkButton
            type="button"
            variant="ghost"
            onClick={() => setOpen(false)}
          >
            {t("close")}
          </PkButton>
        </div>
      ) : (
        <form noValidate onSubmit={submit} className="flex flex-col gap-3">
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-sm font-medium text-pk-ink">
              {t("reasonLegend")}
            </legend>
            {reasons.map((reason) => (
              <label
                key={reason}
                className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-pk-ink"
              >
                <input
                  type="radio"
                  name={`${id}-reason`}
                  value={reason}
                  checked={draft.reason === reason}
                  onChange={() => update({ reason })}
                  className="size-5 accent-pk-accent"
                />
                {t(`reasons.${reason}`)}
              </label>
            ))}
          </fieldset>
          <div className="flex flex-col gap-1">
            <label
              htmlFor={`${id}-details`}
              className="text-sm font-medium text-pk-ink"
            >
              {needDetails ? t("details") : t("detailsOptional")}
            </label>
            <textarea
              id={`${id}-details`}
              value={draft.details}
              maxLength={ITEM_REPORT_DETAILS_MAX}
              rows={4}
              required={needDetails}
              aria-invalid={invalid}
              aria-describedby={`${id}-hint ${id}-counter${invalid ? ` ${id}-error` : ""}`}
              onChange={(event) => update({ details: event.target.value })}
              className="w-full rounded-pk border border-pk-line-strong bg-pk-surface p-3 text-sm text-pk-ink"
            />
            <p id={`${id}-hint`} className="text-xs text-pk-ink-muted">
              {t("detailsHint", { max: ITEM_REPORT_DETAILS_MAX })}
            </p>
            {/* Prompt 70 P2-8: the same live counter as the support form. */}
            <CharacterCounter
              id={`${id}-counter`}
              length={draft.details.trim().length}
              max={ITEM_REPORT_DETAILS_MAX}
            />
            {invalid ? (
              <p
                id={`${id}-error`}
                role="alert"
                className="text-sm text-pk-danger"
              >
                {t("required")}
              </p>
            ) : null}
          </div>
          {mode !== "member" ? (
            <p className="text-xs text-pk-ink-muted">{t("signInNote")}</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <PkButton
              type="submit"
              aria-busy={mutation.isPending}
              disabled={mode === "loading" || mutation.isPending}
            >
              {mutation.isPending
                ? t("sending")
                : mode === "member"
                  ? t("send")
                  : t("signIn")}
            </PkButton>
            <PkButton
              type="button"
              variant="ghost"
              onClick={() => setOpen(false)}
            >
              {t("close")}
            </PkButton>
          </div>
          <ActionMessage notice={notice} signInHref={signInHref} />
        </form>
      )}
    </section>
  );
}
