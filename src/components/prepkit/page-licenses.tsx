import { getTranslations } from "next-intl/server";

import type { Locale } from "@/lib/i18n/config";
import { licenseLabel } from "@/lib/prepkit/license-labels";
import {
  type NoticeSource,
  pageLicenseNotices,
} from "@/lib/prepkit/license-notices";

/**
 * Prompt 64 P1-5: "Licenses used on this page". Every distinct license
 * notice the page's cards carry, once, each collapsed under its license
 * name and authors. Cards link here with `#<id>`; the notice is public and
 * never behind payment.
 */
export async function PageLicenses({
  locale,
  sources,
}: {
  locale: Locale;
  sources: readonly NoticeSource[];
}) {
  const notices = pageLicenseNotices(sources);
  if (!notices.length) return null;
  const t = await getTranslations({
    locale,
    namespace: "prepkit.attribution.pageLicenses",
  });
  return (
    <section
      aria-labelledby="pk-page-licenses"
      className="max-w-pk-prose space-y-2 text-sm"
      data-page-licenses
    >
      <h2 id="pk-page-licenses" className="text-lg font-semibold">
        {t("heading")}
      </h2>
      <p className="text-pk-ink-muted">{t("intro")}</p>
      {notices.map((notice) => (
        <details key={notice.id} id={notice.id} className="scroll-mt-24">
          <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1 font-medium">
            <span lang="en">
              {licenseLabel(notice.license)?.full ?? notice.license ?? ""}
            </span>
            {notice.parties.length ? (
              <>
                <span aria-hidden>·</span>
                <bdi lang="en">{notice.parties.join(", ")}</bdi>
              </>
            ) : null}
          </summary>
          <div
            className="space-y-2 text-xs text-pk-ink-muted"
            lang="en"
            dir="ltr"
          >
            {notice.copyrights.length ? (
              <ul data-license-copyrights>
                {notice.copyrights.map((line) => (
                  <li key={line} className="break-words">
                    {line}
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="whitespace-pre-wrap break-words">{notice.body}</p>
          </div>
        </details>
      ))}
    </section>
  );
}
