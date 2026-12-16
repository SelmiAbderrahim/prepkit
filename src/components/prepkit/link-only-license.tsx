import { getTranslations } from "next-intl/server";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { legalPath } from "@/lib/prepkit/legal";

/** The registry id PrepKit uses for works it only links to. */
export const LINK_ONLY_LICENSE_ID = "non-redistributable";

/**
 * Prompt 70 P2-7: in place of the registry name "Non-redistributable or
 * unverified" (which read like a verdict on the work), a neutral, exact
 * status: PrepKit links to the work, keeps only its title and URL, and makes
 * no claim about its license. A native disclosure, so the explanation opens
 * by keyboard and touch; it links to the attribution page. Link-only and
 * blocked sources stay distinct there (a blocked source has no listing).
 * The disclosure is flow content: never place it inside a <p>.
 */
export async function LinkOnlyLicense({
  locale,
  compact = false,
}: {
  locale: Locale;
  /**
   * One truncated line (the compact attribution footer): a plain link to
   * the attribution page, which carries the explanation, instead of a
   * disclosure that could not open inside the line.
   */
  compact?: boolean;
}) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.ui.licenseNotice",
  });
  if (compact)
    return (
      <a
        href={prefixLocale(legalPath("attribution"), locale)}
        className="inline-flex min-h-11 items-center underline underline-offset-2"
        data-pk-link-only="compact"
      >
        {t("linkOnly")}
      </a>
    );
  return (
    <details className="pk-link-only" data-pk-link-only>
      {/* Prompt 70 N-5.1: a 44px tall target, though it reads inline. */}
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center underline underline-offset-2 [&::-webkit-details-marker]:hidden">
        {t("linkOnly")}
      </summary>
      <span className="mt-1 block text-pk-ink-muted">
        {t("linkOnlyExplain")}{" "}
        <a
          href={prefixLocale(legalPath("attribution"), locale)}
          className="underline underline-offset-2"
        >
          {t("linkOnlyMore")}
        </a>
      </span>
    </details>
  );
}
