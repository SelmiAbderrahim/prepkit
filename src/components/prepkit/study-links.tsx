import type { Locale } from "@/lib/i18n/config";
import {
  readStudyLinks,
  readStudyOrdering,
} from "@/server/prepkit/study-links";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

export async function StudyLinks({
  locale,
  identity,
}: { locale: Locale; identity: string }) {
  const links = await readStudyLinks(identity);
  if (!links.length) return null;
  const t = await getTranslations({ locale, namespace: "prepkit.study" });
  return (
    <section className="space-y-3" aria-label={t("related")}>
      <h2 className="text-lg font-semibold">{t("related")}</h2>
      <p className="text-sm text-pk-ink-muted">{t("notice")}</p>
      <ul className="space-y-2">
        {links.map((link) => (
          <li key={`${link.path}:${link.title}`}>
            <Link
              href={`/${locale}${link.path}`}
              prefetch={false}
              className="inline-flex min-h-11 items-center underline"
            >
              <bdi lang="en">{link.title}</bdi>
            </Link>
            <p className="text-sm text-pk-ink-muted">
              {t(`rules.${link.rule}`)}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export async function StudyOrdering({
  locale,
  pageId,
}: { locale: Locale; pageId: string }) {
  const audiences = (await readStudyOrdering(pageId)).filter(
    (a) => a.ordered.length,
  );
  if (!audiences.length) return null;
  const t = await getTranslations({ locale, namespace: "prepkit.study" });
  const e = await getTranslations({
    locale,
    namespace: "prepkit.detail.editorial",
  });
  return (
    <section className="space-y-3" aria-label={t("start")}>
      <h2 className="text-lg font-semibold">{t("start")}</h2>
      <p className="text-sm text-pk-ink-muted">{t("ordering")}</p>
      {audiences.map((audience) => (
        <div key={audience.level}>
          <h3 className="font-semibold">{e(`levels.${audience.level}`)}</h3>
          <ol className="ms-5 list-decimal">
            {audience.ordered.map((item) => (
              <li key={item.path}>
                <Link
                  href={`/${locale}${item.path}`}
                  prefetch={false}
                  className="inline-flex min-h-11 items-center underline"
                >
                  <bdi lang="en">{item.title}</bdi>
                </Link>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </section>
  );
}
