"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";

import { PkButton } from "@/components/prepkit/button";
import type { Locale } from "@/lib/i18n/config";
import {
  BADGE_HEIGHT,
  BADGE_THEMES,
  BADGE_WIDTH,
  type BadgeTheme,
  badgeSnippet,
} from "@/lib/prepkit/growth";
import { memberApi, memberErrorCode } from "@/lib/prepkit/member-client";

import { runExclusive } from "./exclusive-action";

type Check =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "passed"; at: string }
  | { state: "missing" | "error" | "rateLimited" | "unavailable" };

/**
 * Optional badge for an approved free listing (prompt 41): a light and a
 * dark HTML snippet with a copy button, and a check that fetches the
 * submitter's page through the SSRF-limited server verifier. The badge
 * never affects approval or ranking.
 */
export function BadgeInstaller({
  locale,
  appUrl,
  slug,
  statusToken,
  verifiedAt,
}: {
  locale: Locale;
  appUrl: string;
  slug: string;
  statusToken: string;
  verifiedAt: string | null;
}) {
  const t = useTranslations("prepkit.growth.badge");
  const format = useFormatter();
  const id = useId();
  const [copied, setCopied] = useState<BadgeTheme | "failed" | null>(null);
  const [check, setCheck] = useState<Check>(
    verifiedAt ? { state: "passed", at: verifiedAt } : { state: "idle" },
  );
  const checking = useRef(false);

  const snippets = BADGE_THEMES.map((theme) => ({
    theme,
    code: badgeSnippet({ appUrl, locale, slug, theme, alt: t("alt") }),
  }));

  async function copy(theme: BadgeTheme, code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(theme);
    } catch {
      setCopied("failed");
    }
  }

  async function verify() {
    await runExclusive(checking, async () => {
      setCheck({ state: "checking" });
      try {
        const result = await memberApi().submissions.verifyBadge.mutate({
          token: statusToken,
        });
        setCheck(
          result.status === "passed"
            ? {
                state: "passed",
                at: String(result.verifiedAt ?? new Date().toISOString()),
              }
            : { state: result.status },
        );
      } catch (error) {
        const code = memberErrorCode(error);
        setCheck({
          state:
            code === "TOO_MANY_REQUESTS"
              ? "rateLimited"
              : code === "NOT_FOUND"
                ? "unavailable"
                : "error",
        });
      }
    });
  }

  const origin = appUrl.replace(/\/+$/, "");
  return (
    <section
      aria-labelledby={`${id}-title`}
      className="space-y-4 rounded-pk border border-pk-line bg-pk-surface p-4 sm:p-6"
    >
      <h2 id={`${id}-title`} className="text-lg font-semibold text-pk-ink">
        {t("title")}
      </h2>
      <p className="text-sm text-pk-ink-muted">{t("intro")}</p>
      <div className="grid gap-4 md:grid-cols-2">
        {snippets.map(({ theme, code }) => {
          const label = t(theme);
          return (
            <div key={theme} className="space-y-2">
              <p className="text-sm font-medium text-pk-ink">{label}</p>
              <div
                className={
                  theme === "dark"
                    ? "rounded-pk bg-[#27272a] p-3"
                    : "rounded-pk bg-white p-3"
                }
              >
                <img
                  src={`${origin}/api/prepkit/badge?theme=${theme}&locale=${locale}`}
                  alt={t("alt")}
                  width={BADGE_WIDTH}
                  height={BADGE_HEIGHT}
                  loading="lazy"
                />
              </div>
              <label htmlFor={`${id}-${theme}`} className="sr-only">
                {t("snippetLabel", { theme: label })}
              </label>
              <textarea
                id={`${id}-${theme}`}
                readOnly
                dir="ltr"
                rows={4}
                value={code}
                onFocus={(event) => event.currentTarget.select()}
                className="w-full rounded-pk border border-pk-line-strong bg-pk-sunken p-2 font-mono text-xs text-pk-ink"
              />
              <PkButton
                type="button"
                variant="secondary"
                onClick={() => void copy(theme, code)}
              >
                {copied === theme ? t("copied") : t("copy")}
              </PkButton>
            </div>
          );
        })}
      </div>
      {copied === "failed" ? (
        <p role="alert" className="text-sm font-medium text-pk-danger">
          {t("copyFailed")}
        </p>
      ) : null}
      <div className="space-y-2 border-t border-pk-line pt-4">
        <h3 className="text-base font-semibold text-pk-ink">
          {t("verifyTitle")}
        </h3>
        <p className="text-sm text-pk-ink-muted">{t("verifyIntro")}</p>
        <p aria-live="polite" className="text-sm text-pk-ink">
          {check.state === "checking"
            ? t("verifying")
            : check.state === "passed"
              ? t("passed", {
                  date: format.dateTime(new Date(check.at), {
                    dateStyle: "medium",
                  }),
                })
              : check.state === "idle"
                ? t("notChecked")
                : t(check.state)}
        </p>
        <PkButton
          type="button"
          onClick={() => void verify()}
          disabled={check.state === "checking"}
        >
          {check.state === "checking" ? t("verifying") : t("verify")}
        </PkButton>
      </div>
    </section>
  );
}
