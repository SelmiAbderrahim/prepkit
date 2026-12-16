"use client";

import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";

import { PkCheckbox, pkSelectClass } from "@/components/prepkit/choice";
import {
  type PkSaveState,
  PkStatusSlot,
} from "@/components/prepkit/status-slot";
import { DRILL_DAILY_CAP } from "@/lib/prepkit/access";
import type { FeatureFlags } from "@/lib/prepkit/features";
import { memberApi, memberErrorCode } from "@/lib/prepkit/member-client";
import {
  DRILL_REMINDER_SETTINGS,
  type DrillReminderSetting,
  type NotificationPreferences,
  POLICY_ALERT_SETTINGS,
  type PolicyAlertSetting,
} from "@/lib/prepkit/notifications";
import { cn } from "@/lib/utils";

/**
 * Notification settings (prompt 67). Each choice saves on its own and
 * the server checks every change again.
 */
export function NotificationSettings({
  initial,
  features,
  only,
  emails = true,
}: {
  initial: NotificationPreferences;
  features: FeatureFlags;
  /** Show one group only, for the saved-companies page. */
  only?: "alerts" | "drills";
  /** False while notification emails are not sent: no email is offered. */
  emails?: boolean;
}) {
  const t = useTranslations("prepkit.notifications.settings");
  const id = useId();
  const [values, setValues] = useState(initial);
  const [state, setState] = useState<PkSaveState>("idle");
  const [message, setMessage] = useState<string | undefined>();
  const sequence = useRef(0);

  const save = async (patch: Partial<NotificationPreferences>) => {
    const run = ++sequence.current;
    const before = values;
    setValues({ ...values, ...patch });
    setState("saving");
    try {
      const saved = await memberApi().account.updateNotifications.mutate(patch);
      if (run !== sequence.current) return;
      setValues(saved);
      setState("saved");
    } catch (error) {
      if (run !== sequence.current) return;
      setValues(before);
      setMessage(
        memberErrorCode(error) === null
          ? t("offline")
          : error instanceof Error
            ? error.message
            : undefined,
      );
      setState("error");
    }
  };

  const select = cn(pkSelectClass, "sm:max-w-sm");
  const hint = "text-xs text-pk-ink-muted";
  return (
    <div className="flex flex-col gap-5" data-notification-settings>
      {features.weaknessLoop && only !== "alerts" ? (
        <>
          {emails ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-drills`} className="text-sm font-medium">
                {t("drills.label")}
              </label>
              <select
                id={`${id}-drills`}
                className={select}
                value={values.drillReminders}
                aria-describedby={`${id}-drills-hint`}
                onChange={(event) => {
                  const next = event.target.value as DrillReminderSetting;
                  void save({ drillReminders: next });
                }}
              >
                {DRILL_REMINDER_SETTINGS.map((value) => (
                  <option key={value} value={value}>
                    {t(`drills.options.${value}`)}
                  </option>
                ))}
              </select>
              <p id={`${id}-drills-hint`} className={hint}>
                {t("drills.hint")}
              </p>
            </div>
          ) : null}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-cap`} className="text-sm font-medium">
              {t("cap.label")}
            </label>
            <select
              id={`${id}-cap`}
              className={select}
              value={values.drillDailyCap}
              aria-describedby={`${id}-cap-hint`}
              onChange={(event) =>
                void save({ drillDailyCap: Number(event.target.value) })
              }
            >
              {Array.from(
                { length: DRILL_DAILY_CAP.max - DRILL_DAILY_CAP.min + 1 },
                (_, index) => DRILL_DAILY_CAP.min + index,
              ).map((value) => (
                <option key={value} value={value}>
                  {t("cap.option", { count: value })}
                </option>
              ))}
            </select>
            <p id={`${id}-cap-hint`} className={hint}>
              {t("cap.hint")}
            </p>
          </div>
        </>
      ) : null}
      {/* Every choice but "off" is an email; a stored one can still be ended. */}
      {features.changeAlerts &&
      only !== "drills" &&
      (emails || initial.policyAlerts !== "off") ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-alerts`} className="text-sm font-medium">
            {t("alerts.label")}
          </label>
          <select
            id={`${id}-alerts`}
            className={select}
            value={values.policyAlerts}
            aria-describedby={`${id}-alerts-hint`}
            onChange={(event) => {
              const next = event.target.value as PolicyAlertSetting;
              void save({ policyAlerts: next });
            }}
          >
            {POLICY_ALERT_SETTINGS.map((value) => (
              <option key={value} value={value}>
                {t(`alerts.options.${value}`)}
              </option>
            ))}
          </select>
          <p id={`${id}-alerts-hint`} className={hint}>
            {t("alerts.hint")}
          </p>
        </div>
      ) : null}
      {features.weaknessLoop && emails && !only ? (
        <PkCheckbox
          id={`${id}-lifecycle`}
          checked={values.lifecycleEmails}
          onChange={(event) =>
            void save({ lifecycleEmails: event.target.checked })
          }
          label={t("lifecycle.label")}
          hint={t("lifecycle.hint")}
        />
      ) : null}
      <PkStatusSlot wrap state={state} errorMessage={message} />
    </div>
  );
}
