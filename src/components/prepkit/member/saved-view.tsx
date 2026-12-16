import { getTranslations } from "next-intl/server";
import Link from "next/link";

import { pkButtonVariants } from "@/components/prepkit/button";
import { EmptyState } from "@/components/prepkit/empty-state";
import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { notificationsSendOn } from "@/lib/prepkit/features";
import { guideTarget } from "@/lib/prepkit/guide/entry";
import {
  FAVORITE_TARGET_TYPES,
  type FavoriteTargetType,
} from "@/lib/prepkit/roadmaps";
import { PREPKIT_PATHS } from "@/lib/prepkit/shell";
import { itemKindLabelKey } from "@/lib/prepkit/taxonomy-labels";
import { createTRPCApi } from "@/lib/trpc/server-caller";

import { GrowthBoundary } from "../growth/growth-boundary";
import { NotificationSettings } from "./notification-settings";

import { companyPageSlugs } from "./company-links";
import { RemoveSavedButton } from "./list-actions";
import { SavedTabs } from "./saved-tabs";
import {
  SectionError,
  formatMemberDate,
  memberLinkClass,
  savedItemHref,
} from "./shared";

type Params = Record<string, string | string[] | undefined>;

function parseType(value: unknown): FavoriteTargetType | undefined {
  return typeof value === "string" &&
    (FAVORITE_TARGET_TYPES as readonly string[]).includes(value)
    ? (value as FavoriteTargetType)
    : undefined;
}

function parsePage(value: unknown): number {
  const page = typeof value === "string" ? Number.parseInt(value, 10) : 1;
  return Number.isInteger(page) && page >= 1 && page <= 1000 ? page : 1;
}

function savedHref(
  locale: Locale,
  type: FavoriteTargetType | undefined,
  page = 1,
) {
  const params = new URLSearchParams();
  if (type) params.set("type", type);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return prefixLocale(
    `${PREPKIT_PATHS.member}/saved${query ? `?${query}` : ""}`,
    locale,
  );
}

type SavedRead = Awaited<
  ReturnType<Awaited<ReturnType<typeof createTRPCApi>>["account"]["saved"]>
>;
type Panel = { id: "all" | FavoriteTargetType; page: number; data: SavedRead };

/**
 * Every saved item, newest first, filterable by kind, 24 per page.
 *
 * Prompt 62 P2-3: all five views (All and each kind) are rendered on the
 * server, the requested one visible, so the tabs switch instantly once
 * hydrated (`SavedTabs`) and still work as plain links before that. One
 * unfiltered read usually covers every kind; a kind is read on its own
 * only when the first page does not hold all of it.
 */
export async function SavedView({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: Params;
}) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.member.saved",
  });
  const tv = await getTranslations({
    locale,
    namespace: "prepkit.member.privacy",
  });
  // Prompt 62 P1-24: item-kind labels come from the shared taxonomy map;
  // a filter names the group, a row names its single item.
  const tk = await getTranslations({ locale });
  const removeLabels = {
    action: t("remove"),
    pending: t("removing"),
    offline: tv("offline"),
    failed: tv("failed"),
    removed: t("removed"),
    undo: t("undo"),
  };
  const type = parseType(searchParams.type);
  const page = parsePage(searchParams.page);
  const read = async (
    targetType: FavoriteTargetType | undefined,
    at: number,
  ): Promise<SavedRead | null> => {
    try {
      return await (await createTRPCApi()).account.saved({
        targetType,
        page: at,
      });
    } catch {
      return null;
    }
  };
  const requested = await read(type, page);
  if (!requested) {
    return (
      <SectionError
        headingLevel={2}
        title={t("errorTitle")}
        body={t("errorBody")}
        retryLabel={t("retry")}
        retryHref={savedHref(locale, type, page)}
      />
    );
  }
  const totals = requested.totals;
  const base = !type && page === 1 ? requested : await read(undefined, 1);

  const panelFor = async (
    id: "all" | FavoriteTargetType,
  ): Promise<Panel | null> => {
    const kind = id === "all" ? undefined : id;
    if (kind === type) return { id, page, data: requested };
    if (!base) return null;
    if (!kind) return { id, page: 1, data: base };
    const inBase = base.items.filter((item) => item.targetType === kind);
    if (inBase.length === totals[kind])
      return {
        id,
        page: 1,
        data: { ...base, items: inBase, hasMore: false, page: 1 },
      };
    const own = await read(kind, 1);
    return own ? { id, page: 1, data: own } : null;
  };
  const ids = ["all", ...FAVORITE_TARGET_TYPES] as const;
  const panels = await Promise.all(ids.map(panelFor));

  const total = Object.values(totals).reduce((a, b) => a + b, 0);
  const companyPages = panels.some((panel) =>
    panel?.data.items.some((item) => item.targetType === "company"),
  )
    ? await companyPageSlugs()
    : null;

  const discover = (kind: FavoriteTargetType | undefined) =>
    // Prompt 61: roadmap discovery goes to the roadmap index; P4.3: every
    // approved company is saveable on its policy page.
    kind === "roadmap" ? (
      <Link
        href={prefixLocale(PREPKIT_PATHS.roadmaps, locale)}
        className={pkButtonVariants()}
      >
        {t("browseRoadmaps")}
      </Link>
    ) : kind === "company" ? (
      <Link
        href={prefixLocale(PREPKIT_PATHS.companyPolicies, locale)}
        className={pkButtonVariants()}
      >
        {t("browseCompanies")}
      </Link>
    ) : kind === "question" ? (
      <Link
        href={prefixLocale(PREPKIT_PATHS.questions, locale)}
        className={pkButtonVariants()}
      >
        {t("browseQuestions")}
      </Link>
    ) : (
      <Link
        href={prefixLocale(PREPKIT_PATHS.search, locale)}
        className={pkButtonVariants()}
      >
        {t("search")}
      </Link>
    );

  const renderPanel = (panel: Panel | null, id: "all" | FavoriteTargetType) => {
    const kind = id === "all" ? undefined : id;
    if (!panel) {
      return (
        <SectionError
          headingLevel={2}
          title={t("errorTitle")}
          body={t("errorBody")}
          retryLabel={t("retry")}
          retryHref={savedHref(locale, kind)}
        />
      );
    }
    const { data } = panel;
    const empty = data.items.length === 0;
    const pastEnd = empty && panel.page > 1;
    return (
      <>
        {empty ? (
          <EmptyState
            icon="bookmark"
            title={
              pastEnd
                ? t("emptyFilteredTitle")
                : kind
                  ? t(`emptyKind.${kind}.title`)
                  : t("emptyTitle")
            }
            description={
              kind && !pastEnd ? t(`emptyKind.${kind}.body`) : t("emptyBody")
            }
            action={discover(kind)}
            secondaryAction={
              kind || pastEnd ? (
                <a
                  href={savedHref(locale, undefined)}
                  className={pkButtonVariants({ variant: "secondary" })}
                >
                  {t("showAll")}
                </a>
              ) : (
                <Link
                  href={prefixLocale(PREPKIT_PATHS.roadmaps, locale)}
                  className={pkButtonVariants({ variant: "secondary" })}
                >
                  {t("browseRoadmaps")}
                </Link>
              )
            }
          />
        ) : (
          <ul className="flex flex-col divide-y divide-pk-line rounded-pk-lg border border-pk-line bg-pk-surface">
            {data.items.map((item) => {
              const rowId = `pk-saved-${id}-${item.targetType}-${item.targetId}`;
              return (
                <li
                  key={`${item.targetType}:${item.targetId}`}
                  className="flex flex-col gap-1 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 flex-col gap-0.5">
                    {item.available && item.slug ? (
                      <Link
                        id={rowId}
                        href={savedItemHref(
                          locale,
                          item.targetType,
                          item.slug,
                          companyPages,
                        )}
                        className="min-h-11 content-center break-words font-medium text-pk-ink hover:underline"
                        lang="en"
                        dir="auto"
                      >
                        {item.title}
                      </Link>
                    ) : (
                      <span
                        id={rowId}
                        className="min-h-11 content-center text-pk-ink-muted"
                      >
                        {t("unavailableItem")}
                      </span>
                    )}
                    {/* P2-3: inside a kind's tab the kind is the tab itself,
                        so only "All" names it per row. */}
                    {kind ? null : (
                      <span className="text-xs text-pk-ink-muted">
                        {tk(itemKindLabelKey(item.targetType))}
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col gap-1 sm:items-end">
                    <span className="text-xs text-pk-ink-muted">
                      {t("savedOn", {
                        date: formatMemberDate(locale, item.savedAt) ?? "",
                      })}
                    </span>
                    <RemoveSavedButton
                      targetType={item.targetType}
                      targetId={item.targetId}
                      describedBy={rowId}
                      labels={removeLabels}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {panel.page > 1 || data.hasMore ? (
          <nav
            aria-label={t("pagination")}
            className="flex flex-wrap items-center gap-3"
          >
            {panel.page > 1 ? (
              <a
                href={savedHref(locale, kind, panel.page - 1)}
                className={memberLinkClass}
                rel="prev"
              >
                {t("previous")}
              </a>
            ) : null}
            <span className="text-sm text-pk-ink-muted">
              {t("page", { page: panel.page })}
            </span>
            {data.hasMore ? (
              <a
                href={savedHref(locale, kind, panel.page + 1)}
                className={memberLinkClass}
                rel="next"
              >
                {t("next")}
              </a>
            ) : null}
          </nav>
        ) : null}
      </>
    );
  };

  const initial = type ?? "all";
  // Prompt 67 C.6: a saved company is watched; the alert setting sits here.
  const alerts =
    totals.company > 0
      ? await (async () => {
          try {
            const api = await createTRPCApi();
            const access = await api.members.access();
            if (!access.features.changeAlerts) return null;
            return { access, values: await api.account.notifications() };
          } catch {
            return null;
          }
        })()
      : null;
  const emails = notificationsSendOn();
  return (
    <div className="flex flex-col gap-5" {...guideTarget("saved.list")}>
      <p className="text-sm text-pk-ink-muted">{t("unlimited")}</p>
      {alerts && (emails || alerts.values.policyAlerts !== "off") ? (
        <section
          aria-label={t("alertsLabel")}
          className="rounded-pk-lg border border-pk-line bg-pk-surface p-4"
          data-saved-alerts
        >
          <GrowthBoundary
            locale={locale}
            namespaces={[]}
            extra={["notifications"]}
            ui={["status"]}
          >
            <NotificationSettings
              initial={alerts.values}
              features={alerts.access.features}
              emails={emails}
              only="alerts"
            />
          </GrowthBoundary>
        </section>
      ) : null}
      <SavedTabs
        label={t("filterLabel")}
        initial={initial}
        tabs={ids.map((id) => {
          const kind = id === "all" ? undefined : id;
          return {
            id,
            // The open tab keeps its page; the others start at page 1.
            href: savedHref(locale, kind, kind === type ? page : 1),
            label: kind ? tk(itemKindLabelKey(kind, "other")) : t("all"),
            count: kind ? totals[kind] : total,
          };
        })}
        panels={Object.fromEntries(
          ids.map((id, index) => [id, renderPanel(panels[index] ?? null, id)]),
        )}
      />
    </div>
  );
}
