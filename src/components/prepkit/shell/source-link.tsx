import { Github, Star } from "lucide-react";
import { getTranslations } from "next-intl/server";

import type { Locale } from "@/lib/i18n/config";
import { cn } from "@/lib/utils";
import {
  type SourceRepository,
  sourceRepository,
} from "@/server/prepkit/source-repository";

/**
 * Link to the public source repository with its live star count. Renders
 * nothing until `PREPKIT_SOURCE_REPOSITORY_URL` is configured, and drops the
 * count whenever GitHub does not return one, so the badge never shows a
 * placeholder or a guessed figure.
 */
export async function SourceRepositoryLink({
  locale,
  className,
  repository,
}: {
  locale: Locale;
  className?: string;
  /** Pass a value already read on the page to avoid a second lookup. */
  repository?: SourceRepository | null;
}) {
  const repo = repository === undefined ? await sourceRepository() : repository;
  if (!repo) return null;
  const t = await getTranslations({
    locale,
    namespace: "prepkit.shell.source",
  });
  const stars =
    repo.stars === null
      ? null
      : new Intl.NumberFormat(locale, { notation: "compact" }).format(
          repo.stars,
        );
  return (
    <a
      href={repo.url}
      rel="noopener noreferrer"
      target="_blank"
      className={cn(
        "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-pk px-2.5 text-sm font-medium text-pk-ink-muted transition-colors hover:bg-pk-sunken hover:text-pk-ink motion-reduce:transition-none",
        className,
      )}
    >
      <Github aria-hidden className="size-4 shrink-0" />
      <span className="sr-only">{t("label")}</span>
      {stars ? (
        <span className="inline-flex items-center gap-1" data-github-stars>
          <Star aria-hidden className="size-3.5 shrink-0" />
          <span dir="ltr" className="tabular-nums">
            {stars}
          </span>
          <span className="sr-only">{t("stars")}</span>
        </span>
      ) : null}
    </a>
  );
}
