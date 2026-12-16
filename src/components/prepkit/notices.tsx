import {
  AlertTriangle,
  CheckCircle2,
  CircleHelp,
  ExternalLink,
  Languages,
  Link2,
  Scale,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import type * as React from "react";
import { LegalLinks } from "./legal/links";

import type { Locale } from "@/lib/i18n/config";
import {
  type ALLOWS_AI_VALUES,
  POLICY_DISCLOSURE_KEY,
  type VERIFICATION_STATUSES,
} from "@/lib/prepkit/companies";
import { LICENSE_REGISTRY } from "@/lib/prepkit/registries";
import { cn } from "@/lib/utils";

import { type PkTagTone, PkTagWithIcon } from "./tag";

/** Visible companion to `lang="en"` on imported source material. */
export async function SourceLanguageNotice({
  locale,
  className,
}: {
  locale: Locale;
  className?: string;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.attribution" });
  return (
    <p
      role="note"
      className={cn(
        "flex items-center gap-1.5 text-xs text-pk-ink-muted",
        className,
      )}
    >
      <Languages aria-hidden className="size-3.5 shrink-0" />
      {t("sourceLanguageEnglish")}
    </p>
  );
}

function NoticeFrame({
  icon,
  tone,
  title,
  children,
  className,
}: {
  icon: React.ReactNode;
  tone: "info" | "warning" | "neutral";
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <aside
      aria-label={title}
      className={cn(
        "flex gap-3 rounded-pk-lg border p-4 text-sm",
        tone === "info" && "border-pk-info/30 bg-pk-info-soft",
        tone === "warning" && "border-pk-warning/30 bg-pk-warning-soft",
        tone === "neutral" && "border-pk-line bg-pk-sunken",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "mt-0.5 shrink-0 [&_svg]:size-5",
          tone === "info" && "text-pk-info",
          tone === "warning" && "text-pk-warning",
          tone === "neutral" && "text-pk-ink-muted",
        )}
      >
        {icon}
      </span>
      <div className="flex min-w-0 flex-col gap-1 text-pk-ink">
        <p className="font-semibold">{title}</p>
        {children}
      </div>
    </aside>
  );
}

/**
 * License notice. `share-alike` renders the CC BY-SA section notice that
 * must stay public and separate; `link-only` states that PrepKit links to
 * but does not copy the source. The license name stays official.
 */
export async function LicenseNotice({
  locale,
  variant,
  license,
  work,
  author,
  className,
}: {
  locale: Locale;
  variant: "standard" | "share-alike" | "link-only";
  license: string;
  work: string;
  author: string;
  className?: string;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.attribution" });
  const u = await getTranslations({
    locale,
    namespace: "prepkit.ui.licenseNotice",
  });
  const entry = LICENSE_REGISTRY.find((item) => item.id === license);
  const name = entry?.displayName ?? license;
  const icon = variant === "link-only" ? <Link2 /> : <Scale />;
  const body =
    variant === "share-alike"
      ? t("shareAlikeNotice", { work, author })
      : variant === "link-only"
        ? t("linkOnlyNotice")
        : u("standard", { work, author });
  return (
    <NoticeFrame
      icon={icon}
      tone={variant === "share-alike" ? "info" : "neutral"}
      title={variant === "share-alike" ? u("shareAlikeTitle") : t("license")}
      className={className}
    >
      <p>{body}</p>
      {variant !== "link-only" ? (
        <p className="text-pk-ink-muted">
          {entry?.licenseUrl ? (
            <a
              href={entry.licenseUrl}
              rel="license noopener noreferrer"
              target="_blank"
              lang="en"
              className="inline-flex min-h-11 min-w-11 items-center gap-1 underline underline-offset-2 hover:no-underline"
            >
              {name}
              <ExternalLink aria-hidden className="size-3.5" />
            </a>
          ) : (
            <span lang="en">{name}</span>
          )}
        </p>
      ) : null}
      <p className="text-xs text-pk-ink-muted">{t("noEndorsement")}</p>
    </NoticeFrame>
  );
}

export type AiPolicyStatus = (typeof ALLOWS_AI_VALUES)[number];
export type AiPolicyVerification = (typeof VERIFICATION_STATUSES)[number];

const POLICY_STYLE: Record<
  AiPolicyStatus,
  { tone: PkTagTone; icon: React.ReactNode }
> = {
  yes: { tone: "success", icon: <CheckCircle2 /> },
  some_rounds: { tone: "info", icon: <AlertTriangle /> },
  no: { tone: "danger", icon: <XCircle /> },
  unknown: { tone: "neutral", icon: <CircleHelp /> },
};

function formatDate(locale: Locale, iso: string | null | undefined) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(date);
}

/**
 * Company AI-use policy notice: the dated, sourced status, whether it is
 * stale, and the recruiter reminder that is shown on every policy surface.
 * Unknown stays unknown; the notice never widens a round-level rule.
 */
export async function AiPolicyNotice({
  locale,
  status,
  verification,
  sourceUrl,
  sourceDate,
  lastChecked,
  stale,
  className,
}: {
  locale: Locale;
  status: AiPolicyStatus;
  verification: AiPolicyVerification;
  sourceUrl: string | null;
  sourceDate: string | null;
  lastChecked: string | null;
  stale: boolean;
  className?: string;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit" });
  const style = POLICY_STYLE[status];
  const sourceLabel = formatDate(locale, sourceDate);
  const checkedLabel = formatDate(locale, lastChecked);
  const href = (() => {
    if (!sourceUrl) return null;
    try {
      const url = new URL(sourceUrl);
      return url.protocol === "https:" || url.protocol === "http:"
        ? url.toString()
        : null;
    } catch {
      return null;
    }
  })();
  return (
    <NoticeFrame
      icon={<ShieldAlert />}
      tone={stale || status === "unknown" ? "warning" : "info"}
      title={t("ui.aiPolicy.title")}
      className={className}
    >
      <div className="flex flex-wrap items-center gap-2">
        <PkTagWithIcon tone={style.tone} icon={style.icon}>
          {t(`companies.allowsAI.${status}`)}
        </PkTagWithIcon>
        <PkTagWithIcon
          tone={verification === "verified" ? "success" : "neutral"}
          icon={
            verification === "verified" ? (
              <CheckCircle2 />
            ) : verification === "secondhand" ? (
              <CircleHelp />
            ) : (
              <AlertTriangle />
            )
          }
        >
          {t(`companies.verificationStatus.${verification}`)}
        </PkTagWithIcon>
      </div>
      <p className="text-pk-ink-muted">
        {sourceLabel
          ? t("ui.aiPolicy.sourceDate", { date: sourceLabel })
          : t("ui.aiPolicy.noSourceDate")}
        {checkedLabel ? (
          <>
            {" · "}
            {t("ui.aiPolicy.lastChecked", { date: checkedLabel })}
          </>
        ) : null}
      </p>
      {stale ? (
        <p className="font-medium text-pk-warning">
          {t("companies.policy.stale")}
        </p>
      ) : null}
      <p>{t(POLICY_DISCLOSURE_KEY.replace(/^prepkit\./, ""))}</p>
      <p>{t("legal.pages.ai-policy.sections.1.body")}</p>
      {
        await LegalLinks({
          locale,
          slugs: ["ai-policy", "trademarks", "takedown"],
        })
      }
      {href ? (
        <a
          href={href}
          rel="noopener noreferrer"
          target="_blank"
          className="inline-flex min-h-11 min-w-11 items-center gap-1 font-medium text-pk-accent-text underline underline-offset-2 hover:no-underline"
        >
          {t("ui.aiPolicy.viewSource")}
          <ExternalLink aria-hidden className="size-3.5" />
        </a>
      ) : null}
    </NoticeFrame>
  );
}
