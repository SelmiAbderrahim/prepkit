import { ChevronDown, ExternalLink, ShieldCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { roadmapChangeNote } from "./derived-roadmap";
import { LegalLinks } from "./legal/links";
import { LINK_ONLY_LICENSE_ID, LinkOnlyLicense } from "./link-only-license";
import { CopySourceVersion } from "./listing-interactions";

import type { Locale } from "@/lib/i18n/config";
import { licenseLabel } from "@/lib/prepkit/license-labels";
import { licenseNoticeId } from "@/lib/prepkit/license-notices";
import {
  type NoteRecordKind,
  modificationNoteFor,
} from "@/lib/prepkit/modification-notes";
import { SOURCE_REPOSITORY_REGISTRY } from "@/lib/prepkit/registries";
import { cn } from "@/lib/utils";

export type AttributionSource = {
  /**
   * Registry license id, e.g. `mit` or `cc-by-4.0`. Null for an original
   * PrepKit listing that derives nothing from a licensed source.
   */
  license: string | null;
  /**
   * Source registry id (e.g. `system-design-primer`), an `owner/name`
   * repository, or a canonical URL for link-only sources.
   */
  sourceRepo: string | null;
  sourceUrl: string;
  party: string;
  sourceCommit?: string | null;
  lastSynced?: string | null;
  modificationNote?: string | null;
  notice?: string | null;
  /**
   * Prompt 64 P1-4: what the record is, so a combined source note shows
   * only the sentence about this kind of record.
   */
  record?: NoteRecordKindInput;
};
type NoteRecordKindInput = { kind: NoteRecordKind; type?: string | null };

const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** Only http(s) links render as links; anything else stays plain text. */
function safeHref(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

/**
 * Visible source and license credit for derived material. It is public on
 * every page that renders derived content and is never placed behind a
 * paid gate. The license name stays in its official form.
 */
export async function AttributionFooter({
  locale,
  source,
  compact = false,
  collapsible = false,
  disclosureOnly = false,
  takedownTarget,
  className,
  noticeOnPage = false,
}: {
  locale: Locale;
  source: AttributionSource;
  compact?: boolean;
  collapsible?: boolean;
  /**
   * Prompt 61 P3.2: only the "Source and license details" disclosure; the
   * caller shows the visible author and linked license credit itself.
   */
  disclosureOnly?: boolean;
  /**
   * Prompt 62 P1-29: the one copyright link on a detail page, prefilled
   * for this item (replaces a second, generic takedown link).
   */
  takedownTarget?: { type: string; id: string };
  className?: string;
  /**
   * Prompt 64 P1-5: the page prints this notice once in "Licenses used on
   * this page" (`PageLicenses`); link to it instead of repeating it.
   */
  noticeOnPage?: boolean;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.attribution" });
  const u = await getTranslations({ locale, namespace: "prepkit.ui.listing" });
  const sourceHref = safeHref(source.sourceUrl);
  // Prompt 70 P3-3: a derived roadmap's PrepKit-written note is translated;
  // the stored English note stays on the record as provenance.
  const changes =
    (await roadmapChangeNote(locale, source.modificationNote)) ??
    modificationNoteFor(source.modificationNote, source.record);
  if (!source.license || !source.sourceRepo) {
    return (
      <footer
        className={cn(
          "border-t border-pk-line pt-3 text-xs text-pk-ink-muted",
          className,
        )}
      >
        <p>{u("originalDescription", { party: source.party })}</p>
      </footer>
    );
  }
  const license = licenseLabel(source.license);
  const licenseName = license?.full ?? source.license;
  const registered = SOURCE_REPOSITORY_REGISTRY.find(
    (item) => item.id === source.sourceRepo,
  );
  const repoLabel = registered?.ownerName ?? source.sourceRepo;
  const repoHref = registered
    ? safeHref(registered.repositoryUrl)
    : REPO_PATTERN.test(source.sourceRepo)
      ? `https://github.com/${source.sourceRepo}`
      : safeHref(source.sourceRepo);
  const synced = source.lastSynced ? new Date(source.lastSynced) : null;
  const syncedDisplay =
    synced && !Number.isNaN(synced.getTime())
      ? {
          dateTime: synced.toISOString(),
          label: new Intl.DateTimeFormat(locale, {
            dateStyle: "medium",
            timeZone: "UTC",
          }).format(synced),
        }
      : null;

  const licenseCredit =
    source.license === LINK_ONLY_LICENSE_ID ? (
      // Prompt 70 P2-7: a neutral "Linked only" status, not a license name.
      await LinkOnlyLicense({ locale })
    ) : license?.url ? (
      <a
        href={license.url}
        rel="license noopener noreferrer"
        target="_blank"
        lang="en"
        className={cn(
          "inline-flex min-h-11 items-center rounded-pk underline underline-offset-2 hover:text-pk-ink",
        )}
      >
        {licenseName}
      </a>
    ) : (
      <span lang="en">{licenseName}</span>
    );
  // The disclosure-only card variant shows license and author above.
  const folded = collapsible || disclosureOnly;
  const provenance = (
    <>
      <dl className="grid min-w-0 grid-cols-1 gap-3">
        {!folded ? (
          <div className="min-w-0">
            <dt className="font-medium text-pk-ink">{t("license")}:</dt>
            <dd className="min-w-0">{licenseCredit}</dd>
          </div>
        ) : null}
        <div className="min-w-0">
          <dt className="font-medium text-pk-ink">{t("repository")}:</dt>
          <dd className="min-w-0 font-mono">
            {repoHref ? (
              <a
                href={repoHref}
                rel="noopener noreferrer"
                target="_blank"
                dir="ltr"
                title={repoLabel}
                className={cn(
                  "flex min-h-11 min-w-0 items-center rounded-pk underline underline-offset-2 hover:text-pk-ink",
                )}
              >
                <span className="min-w-0 truncate">{repoLabel}</span>
              </a>
            ) : (
              <span dir="ltr" title={repoLabel} className="block truncate">
                {repoLabel}
              </span>
            )}
          </dd>
        </div>
        {!compact ? (
          <>
            {!folded ? (
              <div className="min-w-0">
                <dt className="font-medium text-pk-ink">{t("author")}:</dt>
                <dd className="min-w-0 break-words">{source.party}</dd>
              </div>
            ) : null}
            {source.sourceCommit ? (
              <div className="min-w-0">
                <dt className="font-medium text-pk-ink">
                  {t("sourceVersion")}:
                </dt>
                <dd className="flex min-w-0 items-center gap-1">
                  {/* P3.4: seven characters on screen; the full immutable
                      hash stays in the title, the accessible name and the
                      copy action. */}
                  <code
                    dir="ltr"
                    title={source.sourceCommit}
                    aria-label={source.sourceCommit}
                    className="shrink-0 font-mono"
                  >
                    {source.sourceCommit.slice(0, 7)}
                  </code>
                  <CopySourceVersion
                    version={source.sourceCommit}
                    copyLabel={u("copyVersion")}
                    copiedLabel={u("versionCopied")}
                    failedLabel={u("copyFailed")}
                  />
                </dd>
              </div>
            ) : null}
            {syncedDisplay ? (
              <div className="min-w-0">
                <dt className="font-medium text-pk-ink">{t("lastChecked")}:</dt>
                <dd className="min-w-0">
                  <time
                    className="whitespace-nowrap"
                    dateTime={syncedDisplay.dateTime}
                  >
                    {syncedDisplay.label}
                  </time>
                </dd>
              </div>
            ) : null}
            {changes ? (
              <div className="min-w-0">
                <dt className="font-medium text-pk-ink">{t("changes")}:</dt>
                <dd className="min-w-0 break-words">{changes}</dd>
              </div>
            ) : null}
          </>
        ) : null}
      </dl>
      {sourceHref && !compact && !folded ? (
        <a
          href={sourceHref}
          rel="noopener noreferrer"
          target="_blank"
          className={cn(
            "mt-2 inline-flex min-h-11 min-w-11 items-center gap-1 rounded-pk font-medium text-pk-accent-text underline underline-offset-2 hover:no-underline",
          )}
        >
          {t("visitOriginal")}
          <ExternalLink aria-hidden className="size-3.5" />
        </a>
      ) : null}
      {source.notice && noticeOnPage ? (
        <a
          href={`#${licenseNoticeId(source.notice)}`}
          className="mt-2 inline-flex min-h-11 items-center rounded-pk underline underline-offset-2 hover:text-pk-ink"
          data-license-text-link
        >
          {t("noticeOnPage")}
        </a>
      ) : source.notice ? (
        folded ? (
          <p
            className="mt-3 whitespace-pre-wrap break-words"
            lang="en"
            dir="auto"
          >
            {source.notice}
          </p>
        ) : (
          <details className="mt-2">
            <summary
              className={cn(
                "min-h-11 cursor-pointer rounded-pk py-3 font-medium",
              )}
            >
              {/* P1-29: the license is already named above; the summary
                  names the notice instead of repeating it. */}
              {t("noticeText")}
            </summary>
            <p className="whitespace-pre-wrap break-words" lang="en" dir="auto">
              {source.notice}
            </p>
          </details>
        )
      ) : null}
      {
        await LegalLinks({
          locale,
          slugs: ["attribution", "takedown"],
          query: takedownTarget
            ? {
                takedown: new URLSearchParams({
                  targetType: takedownTarget.type,
                  targetId: takedownTarget.id,
                }).toString(),
              }
            : undefined,
        })
      }
    </>
  );
  if (disclosureOnly)
    return (
      <details
        className={cn(
          "group min-w-0 text-xs text-pk-ink-muted [&[open]]:basis-full",
          className,
        )}
        data-pk-provenance
      >
        <summary
          className={cn(
            "flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-pk text-sm font-medium text-pk-accent-text [&::-webkit-details-marker]:hidden",
          )}
        >
          {t("sourceAndLicense")}
          <ChevronDown
            aria-hidden
            className="size-3.5 shrink-0 group-open:rotate-180 motion-safe:transition-transform"
          />
        </summary>
        <div className="min-w-0 space-y-2 border-t border-pk-line pt-2">
          {/* A div: the link-only status is a <details> (prompt 70 P2-7). */}
          <div>
            {t("license")}: {licenseCredit}
          </div>
          <p className="break-words">
            {t("author")}: <span dir="auto">{source.party}</span>
          </p>
          {provenance}
        </div>
      </details>
    );
  return (
    <footer
      className={cn(
        "min-w-0 border-t border-pk-line pt-3 text-xs text-pk-ink-muted",
        className,
      )}
    >
      <p className="sr-only">{t("sourceAndLicense")}</p>
      {collapsible ? (
        <>
          <div className="flex min-w-0 items-center gap-2">
            <ShieldCheck
              aria-hidden
              className="size-4 shrink-0 text-pk-ink-muted"
            />
            <span
              className="min-w-0 flex-1 truncate"
              title={`${licenseName} · ${source.party}${syncedDisplay ? ` · ${u("checked")} ${syncedDisplay.label}` : ""}`}
            >
              {source.license === LINK_ONLY_LICENSE_ID
                ? await LinkOnlyLicense({ locale, compact: true })
                : licenseCredit}{" "}
              <span aria-hidden>·</span> <span>{source.party}</span>
            </span>
            {syncedDisplay ? (
              <>
                <span aria-hidden className="shrink-0">
                  ·
                </span>
                <time
                  className="shrink-0 whitespace-nowrap"
                  dateTime={syncedDisplay.dateTime}
                  title={`${u("checked")} ${syncedDisplay.label}`}
                >
                  <span className="sr-only sm:not-sr-only">
                    {u("checked")}{" "}
                  </span>
                  {syncedDisplay.label}
                </time>
              </>
            ) : null}
          </div>
          <details className="group mt-1 min-w-0">
            <summary
              className={cn(
                "flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-pk py-3 font-medium text-pk-accent-text [&::-webkit-details-marker]:hidden",
              )}
            >
              {u("provenance")}
              <ChevronDown
                aria-hidden
                className="size-3.5 shrink-0 group-open:rotate-180 motion-safe:transition-transform"
              />
            </summary>
            <div className="min-w-0 pt-2">{provenance}</div>
          </details>
        </>
      ) : (
        provenance
      )}
    </footer>
  );
}
