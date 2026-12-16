"use client";

import { useFormatter, useTranslations } from "next-intl";
import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useId, useState } from "react";

import { PkButton } from "@/components/prepkit/button";
import { EmptyState } from "@/components/prepkit/empty-state";
import { StatePanel } from "@/components/prepkit/state-panel";
import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { memberApi, memberErrorCode } from "@/lib/prepkit/member-client";
import type {
  SubmissionProposal,
  SubmissionStatus,
} from "@/lib/prepkit/submissions";

import { pkControlClass } from "@/components/prepkit/field";
import { cn } from "@/lib/utils";
import { BadgeInstaller } from "./badge-installer";
import {
  type SavedSubmission,
  forgetSubmission,
  savedSubmissions,
  statusHref,
} from "./submission-storage";
import { useFragmentToken } from "./use-fragment-token";

type StatusResult = {
  status: SubmissionStatus;
  proposal: SubmissionProposal;
  listingKind: string;
  moderatorNotes: string | null;
  listingSlug: string | null;
  badgeVerifiedAt: string | Date | null;
  createdAt: string | Date;
};

type Load =
  | { state: "loading" }
  | { state: "ready"; data: StatusResult }
  | { state: "notFound" | "failed" | "offline" };

const STATE_KEY: Record<SubmissionStatus, string> = {
  draft: "draft",
  pending: "pending",
  approved: "approved",
  rejected: "rejected",
  needs_changes: "needsChanges",
};

/**
 * Private submission status (prompt 41). The token in the URL fragment is
 * the only authority; without it the page lists links saved on this
 * device. Approved free listings get the optional badge installer;
 * requested changes can be edited and sent again from here.
 */
export function SubmissionStatusView({
  locale,
  appUrl,
}: {
  locale: Locale;
  appUrl: string;
}) {
  const t = useTranslations("prepkit.growth.status");
  const tSubmit = useTranslations("prepkit.growth.submit");
  const format = useFormatter();
  const id = useId();
  const token = useFragmentToken();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [saved, setSaved] = useState<SavedSubmission[]>([]);
  const [editing, setEditing] = useState(false);
  const [edit, setEdit] = useState({
    url: "",
    title: "",
    description: "",
    publisher: "",
  });
  const [sending, setSending] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // The attestation is given again for every edited version.
  const [attested, setAttested] = useState(false);
  const [attestError, setAttestError] = useState(false);
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const fetchStatus = useCallback(async (value: string) => {
    setLoad({ state: "loading" });
    try {
      const data = (await memberApi().submissions.status.query({
        token: value,
      })) as unknown as StatusResult;
      setLoad({ state: "ready", data });
      setEdit({
        url: data.proposal.url,
        title: data.proposal.title,
        description: data.proposal.description,
        publisher: data.proposal.publisherName,
      });
    } catch (error) {
      const code = memberErrorCode(error);
      setLoad({
        state:
          code === "NOT_FOUND"
            ? "notFound"
            : code === null
              ? "offline"
              : "failed",
      });
    }
  }, []);

  useEffect(() => {
    setSaved(savedSubmissions());
  }, []);

  useEffect(() => {
    if (token) void fetchStatus(token);
  }, [token, fetchStatus]);

  /** A draft is waiting for the emailed code; it can be entered here too. */
  async function confirmCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || confirming) return;
    const value = code.trim();
    if (value.length < 32) {
      setCodeError(tSubmit("codeInvalid"));
      return;
    }
    setConfirming(true);
    setCodeError(null);
    try {
      await memberApi().submissions.verifyGuest.mutate({ token: value });
      setCode("");
      await fetchStatus(token);
    } catch (error) {
      const status = memberErrorCode(error);
      setCodeError(
        status === "NOT_FOUND" || status === "BAD_REQUEST"
          ? tSubmit("codeInvalid")
          : status === null
            ? t("offline")
            : tSubmit("failed"),
      );
    } finally {
      setConfirming(false);
    }
  }

  async function resubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || load.state !== "ready" || sending) return;
    if (!attested) {
      setAttestError(true);
      return;
    }
    setSending(true);
    setEditError(null);
    try {
      const result = await memberApi().submissions.resubmit.mutate({
        statusToken: token,
        proposal: {
          ...load.data.proposal,
          url: edit.url.trim(),
          title: edit.title.trim(),
          description: edit.description.trim(),
          publisherName: edit.publisher.trim(),
          originalContentConfirmed: true,
        },
      });
      if (result.kind === "duplicate") {
        setEditError(tSubmit("duplicateReview"));
        return;
      }
      setEditing(false);
      setAttested(false);
      setNotice(t("resubmitted"));
      await fetchStatus(token);
    } catch (error) {
      const code = memberErrorCode(error);
      setEditError(
        code === "TOO_MANY_REQUESTS"
          ? tSubmit("rateLimited")
          : code === "BAD_REQUEST"
            ? tSubmit("errorSummary")
            : code === null
              ? t("offline")
              : t("failed"),
      );
    } finally {
      setSending(false);
    }
  }

  if (token === undefined) {
    return (
      <p role="status" className="text-sm text-pk-ink-muted">
        {t("loading")}
      </p>
    );
  }

  if (token === null) {
    return (
      <div className="space-y-6">
        <p className="text-pk-ink-muted">{t("missingToken")}</p>
        <section aria-labelledby={`${id}-saved`} className="space-y-3">
          <h2 id={`${id}-saved`} className="text-lg font-semibold text-pk-ink">
            {t("savedTitle")}
          </h2>
          {saved.length === 0 ? (
            <EmptyState
              compact
              headingLevel={3}
              icon="inbox"
              title={t("savedEmpty")}
            />
          ) : (
            <ul className="divide-y divide-pk-line rounded-pk border border-pk-line">
              {saved.map((item) => (
                <li
                  key={item.token}
                  className="flex flex-wrap items-center justify-between gap-3 p-3"
                >
                  <div className="min-w-0">
                    <a
                      href={statusHref(locale, item.token)}
                      className="inline-flex min-h-11 min-w-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
                    >
                      {item.title}
                    </a>
                    <p className="text-xs text-pk-ink-muted">
                      {t("submittedOn", {
                        date: format.dateTime(new Date(item.createdAt), {
                          dateStyle: "medium",
                        }),
                      })}
                    </p>
                  </div>
                  <PkButton
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      forgetSubmission(item.token);
                      setSaved(savedSubmissions());
                    }}
                  >
                    {t("forget")}
                  </PkButton>
                </li>
              ))}
            </ul>
          )}
        </section>
        <PkButton asChild variant="secondary">
          <Link href={prefixLocale("/submit", locale)}>
            {tSubmit("submitAnother")}
          </Link>
        </PkButton>
      </div>
    );
  }

  if (load.state === "loading") {
    return (
      <p role="status" className="text-sm text-pk-ink-muted">
        {t("loading")}
      </p>
    );
  }
  if (load.state !== "ready") {
    return (
      <StatePanel
        kind={
          load.state === "notFound"
            ? "notFound"
            : load.state === "offline"
              ? "offline"
              : "error"
        }
        title={t(load.state)}
        live
        primaryAction={
          load.state === "notFound" ? (
            <PkButton asChild variant="secondary">
              <Link href={prefixLocale("/submit", locale)}>
                {tSubmit("submitAnother")}
              </Link>
            </PkButton>
          ) : (
            <PkButton type="button" onClick={() => void fetchStatus(token)}>
              {t("retry")}
            </PkButton>
          )
        }
      />
    );
  }

  const data = load.data;
  const field = pkControlClass;
  return (
    <div className="space-y-6">
      <section
        aria-labelledby={`${id}-state`}
        className="space-y-2 rounded-pk border border-pk-line bg-pk-surface p-4 sm:p-6"
      >
        <h2 id={`${id}-state`} className="text-lg font-semibold text-pk-ink">
          <span dir="auto">{data.proposal.title}</span>
        </h2>
        <p className="text-xs text-pk-ink-muted">
          {t("submittedOn", {
            date: format.dateTime(new Date(data.createdAt), {
              dateStyle: "medium",
            }),
          })}
        </p>
        <p className="text-pk-ink">{t(STATE_KEY[data.status])}</p>
        {notice ? (
          <p role="status" className="text-sm text-pk-success">
            {notice}
          </p>
        ) : null}
        {data.moderatorNotes ? (
          <div className="rounded-pk bg-pk-sunken p-3">
            <p className="text-sm font-medium text-pk-ink">{t("reviewNote")}</p>
            <p className="text-sm text-pk-ink" dir="auto">
              {data.moderatorNotes}
            </p>
          </div>
        ) : null}
        {data.status === "approved" && data.listingSlug ? (
          <PkButton asChild>
            <Link href={prefixLocale(`/listings/${data.listingSlug}`, locale)}>
              {t("viewListing")}
            </Link>
          </PkButton>
        ) : null}
        {data.status === "needs_changes" && !editing ? (
          <PkButton type="button" onClick={() => setEditing(true)}>
            {t("edit")}
          </PkButton>
        ) : null}
        {data.status === "draft" ? (
          <form
            noValidate
            onSubmit={confirmCode}
            className="space-y-3"
            aria-busy={confirming}
          >
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={`${id}-code`}
                className="text-sm font-medium text-pk-ink"
              >
                {tSubmit("codeLabel")}
              </label>
              <input
                id={`${id}-code`}
                name="code"
                autoComplete="one-time-code"
                dir="ltr"
                spellCheck={false}
                value={code}
                onChange={(event) => {
                  setCode(event.target.value);
                  setCodeError(null);
                }}
                aria-invalid={codeError ? true : undefined}
                aria-describedby={codeError ? `${id}-code-error` : undefined}
                className={cn(pkControlClass, "font-mono")}
              />
              {codeError ? (
                <p
                  id={`${id}-code-error`}
                  role="alert"
                  className="text-sm font-medium text-pk-danger"
                >
                  {codeError}
                </p>
              ) : null}
            </div>
            <PkButton type="submit" disabled={confirming}>
              {confirming ? tSubmit("verifying") : tSubmit("verify")}
            </PkButton>
          </form>
        ) : null}
        {data.status === "draft" || data.status === "rejected" ? (
          <PkButton asChild variant="secondary">
            <Link href={prefixLocale("/submit", locale)}>
              {tSubmit("submitAnother")}
            </Link>
          </PkButton>
        ) : null}
      </section>

      {data.status === "needs_changes" && editing ? (
        <form
          noValidate
          onSubmit={resubmit}
          className="space-y-4"
          aria-busy={sending}
        >
          {(
            [
              ["url", tSubmit("urlLabel"), "ltr"],
              ["title", tSubmit("titleLabel"), undefined],
              ["publisher", tSubmit("publisherLabel"), undefined],
            ] as const
          ).map(([key, label, dir]) => (
            <div key={key} className="flex flex-col gap-1.5">
              <label
                htmlFor={`${id}-${key}`}
                className="text-sm font-medium text-pk-ink"
              >
                {label}
              </label>
              <input
                id={`${id}-${key}`}
                dir={dir}
                value={edit[key]}
                onChange={(event) =>
                  setEdit({ ...edit, [key]: event.target.value })
                }
                className={field}
              />
            </div>
          ))}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={`${id}-description`}
              className="text-sm font-medium text-pk-ink"
            >
              {tSubmit("descriptionLabel")}
            </label>
            <textarea
              id={`${id}-description`}
              rows={4}
              maxLength={500}
              value={edit.description}
              onChange={(event) =>
                setEdit({ ...edit, description: event.target.value })
              }
              className={`${field} py-2`}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="flex items-start gap-3">
              <input
                id={`${id}-original`}
                type="checkbox"
                checked={attested}
                onChange={(event) => {
                  setAttested(event.target.checked);
                  setAttestError(false);
                }}
                aria-invalid={attestError ? true : undefined}
                aria-describedby={
                  attestError ? `${id}-original-error` : undefined
                }
                className="mt-0.5 size-5 shrink-0 accent-pk-accent"
              />
              <label
                htmlFor={`${id}-original`}
                className="-my-3 block cursor-pointer py-3 text-sm text-pk-ink"
              >
                {tSubmit("originalLabel")}
              </label>
            </div>
            {attestError ? (
              <p
                id={`${id}-original-error`}
                role="alert"
                className="text-sm font-medium text-pk-danger"
              >
                {tSubmit("required")}
              </p>
            ) : null}
          </div>
          {editError ? (
            <p role="alert" className="text-sm font-medium text-pk-danger">
              {editError}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <PkButton type="submit" disabled={sending}>
              {sending ? t("resubmitting") : t("resubmit")}
            </PkButton>
            <PkButton
              type="button"
              variant="ghost"
              onClick={() => setEditing(false)}
            >
              {t("cancelEdit")}
            </PkButton>
          </div>
        </form>
      ) : null}

      {data.status === "approved" &&
      data.listingKind === "free_with_badge" &&
      data.listingSlug ? (
        <BadgeInstaller
          locale={locale}
          appUrl={appUrl}
          slug={data.listingSlug}
          statusToken={token}
          verifiedAt={
            data.badgeVerifiedAt ? String(data.badgeVerifiedAt) : null
          }
        />
      ) : null}
    </div>
  );
}
