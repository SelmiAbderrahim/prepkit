"use client";

import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";

import { pkSelectClass } from "@/components/prepkit/choice";
import { ConfirmDialog } from "@/components/prepkit/confirm-dialog";
import type { Locale } from "@/lib/i18n/config";
import type { InterviewSettings } from "@/lib/prepkit/interview";
import { memberApi } from "@/lib/prepkit/member-client";

import { JobButton } from "../jobs/job-button";

/** Delete one drill with its attempts and the scores they added. Every plan. */
export function DeleteDrill({
  drillId,
  locale,
  after = "list",
}: {
  drillId: string;
  locale: Locale;
  /** Where to go after deleting: back to the list, or reload this page. */
  after?: "list" | "reload";
}) {
  const t = useTranslations("prepkit.drills.delete");
  return (
    <ConfirmDialog
      trigger={<JobButton variant="ghost">{t("action")}</JobButton>}
      title={t("title")}
      description={t("confirm")}
      confirmLabel={t("confirmAction")}
      cancelLabel={t("cancel")}
      pendingLabel={t("deleting")}
      errorLabel={t("error")}
      destructive
      onConfirm={async () => {
        await memberApi().drills.delete.mutate({ drillId });
        if (after === "reload") window.location.reload();
        else window.location.assign(`/${locale}/member/drills`);
        return true;
      }}
    />
  );
}

/**
 * Add drills from the reviewed AI-engineering questions of one topic (Pro).
 * The select is uncontrolled so a choice made before hydration counts.
 */
export function TopicDrillAdder({
  topics,
  language,
}: {
  topics: Array<{ topicId: string; label: string; questions: number }>;
  language: InterviewSettings["language"];
}) {
  const t = useTranslations("prepkit.drills.topics");
  const id = useId();
  const select = useRef<HTMLSelectElement>(null);
  const [state, setState] = useState<
    { kind: "idle" | "busy" | "error" } | { kind: "added"; count: number }
  >({ kind: "idle" });
  const add = async () => {
    const topicId = select.current?.value;
    if (!topicId) return;
    setState({ kind: "busy" });
    try {
      const result = await memberApi().drills.addTopic.mutate({
        topicId,
        language,
      });
      setState({ kind: "added", count: result.added });
      if (result.added > 0) window.location.reload();
    } catch {
      setState({ kind: "error" });
    }
  };
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex min-w-0 flex-col gap-1.5">
        <label htmlFor={`${id}-topic`} className="text-sm font-medium">
          {t("label")}
        </label>
        <select
          id={`${id}-topic`}
          ref={select}
          className={pkSelectClass}
          defaultValue={topics[0]?.topicId}
        >
          {topics.map((topic) => (
            <option key={topic.topicId} value={topic.topicId}>
              {t("option", { topic: topic.label, count: topic.questions })}
            </option>
          ))}
        </select>
      </div>
      <JobButton
        variant="secondary"
        onClick={() => void add()}
        disabled={state.kind === "busy"}
        aria-busy={state.kind === "busy"}
      >
        {t("add")}
      </JobButton>
      <p role="status" aria-live="polite" className="basis-full text-sm">
        {state.kind === "added"
          ? t("added", { count: state.count })
          : state.kind === "error"
            ? t("error")
            : ""}
      </p>
    </div>
  );
}
