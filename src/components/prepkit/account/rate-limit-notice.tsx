"use client";

import { useTranslations } from "next-intl";

/**
 * Rate-limited state. The wait is announced once (polite); the ticking
 * number is visual only, so screen readers are not interrupted every second.
 */
export function RateLimitNotice({
  remaining,
  waitSeconds,
}: {
  remaining: number;
  waitSeconds: number;
}) {
  const t = useTranslations("prepkit.account.rateLimited");
  return (
    <div aria-live="polite">
      {remaining > 0 ? (
        <div className="rounded-pk border border-pk-warning/30 bg-pk-warning-soft p-3 text-sm text-pk-ink">
          <p className="font-semibold">{t("title")}</p>
          <p>{t("body", { seconds: waitSeconds })}</p>
          <p aria-hidden className="mt-1 tabular-nums text-pk-ink-muted">
            {t("countdown", { seconds: remaining })}
          </p>
        </div>
      ) : null}
    </div>
  );
}
