import { SectionBreadcrumb } from "@/components/prepkit/shell/section-breadcrumb";
import "server-only";
import { PkButton } from "@/components/prepkit/button";
import { pkCardClass } from "@/components/prepkit/card";
import { EmptyState } from "@/components/prepkit/empty-state";
import { GrowthBoundary } from "@/components/prepkit/growth/growth-boundary";
import { ShellPageHeader } from "@/components/prepkit/shell/page-header";
import { PkTag } from "@/components/prepkit/tag";
import { env } from "@/lib/env";
import { type Locale, parseLocale, prefixLocale } from "@/lib/i18n/config";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { supportPublicId } from "@/lib/prepkit/support";
import { createTRPCApi } from "@/lib/trpc/server-caller";
import { getShellViewer } from "@/server/prepkit/shell-viewer";
import { TRPCError } from "@trpc/server";
import {
  getMessages,
  getTranslations,
  setRequestLocale,
} from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ResolveSupport, SupportForm } from "./forms";
import { SupportThread } from "./thread";
import type { SupportLabels } from "./types";
export type SupportPageProps = {
  params: Promise<{ locale: string; publicId?: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};
export async function supportMetadata(
  props: SupportPageProps,
  newRequest = false,
) {
  const { locale: raw, publicId } = await props.params;
  const locale = parseLocale(raw);
  const t = await getTranslations({ locale, namespace: "prepkit.support" });
  return prepkitMetadata({
    locale,
    path: `/member/support${newRequest ? "/new" : publicId ? `/${publicId}` : ""}`,
    title: t(newRequest ? "newRequest" : "title"),
    description: t("description"),
    visibility: "private",
  });
}
async function context(props: SupportPageProps) {
  const { locale: raw, publicId } = await props.params;
  const locale = parseLocale(raw);
  setRequestLocale(locale);
  const viewer = await getShellViewer();
  if (viewer.status !== "member") notFound();
  const messages = await getMessages({ locale });
  const labels = (messages.prepkit as { support: SupportLabels }).support;
  const api = (await createTRPCApi()).support;
  return { locale, publicId, viewer, labels, api };
}
function relative(date: Date | string, locale: Locale) {
  const seconds = (new Date(date).getTime() - Date.now()) / 1000;
  const unit =
    Math.abs(seconds) >= 86400
      ? "day"
      : Math.abs(seconds) >= 3600
        ? "hour"
        : "minute";
  return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(
    Math.round(
      seconds / (unit === "day" ? 86400 : unit === "hour" ? 3600 : 60),
    ),
    unit,
  );
}
function pageNumber(value: string | string[] | undefined) {
  return typeof value === "string" && /^\d{1,4}$/.test(value)
    ? Math.min(1000, Number(value))
    : 0;
}
function Pagination({
  page,
  hasNext,
  path,
  labels,
}: {
  page: number;
  hasNext: boolean;
  path: (page: number) => string;
  labels: SupportLabels;
}) {
  return (
    <nav className="my-4 flex gap-3">
      {page > 0 && (
        <PkButton variant="secondary" asChild>
          <a href={path(page - 1)}>{labels.previous}</a>
        </PkButton>
      )}
      {hasNext && (
        <PkButton variant="secondary" asChild>
          <a href={path(page + 1)}>{labels.next}</a>
        </PkButton>
      )}
    </nav>
  );
}
/**
 * P1-20: the support form reads its rule, error and counter copy on the
 * client (`prepkit.support`, `prepkit.ui.form`), so only those sections
 * join the shared client catalog, and only around the form.
 */
function SupportFormMessages({
  locale,
  children,
}: {
  locale: Locale;
  children: ReactNode;
}) {
  return (
    <GrowthBoundary
      locale={locale}
      namespaces={[]}
      extra={["support"]}
      ui={["form"]}
    >
      {children}
    </GrowthBoundary>
  );
}
export async function MemberSupportList(props: SupportPageProps) {
  const { locale, labels, api } = await context(props);
  const query = await props.searchParams;
  const page = pageNumber(query?.page);
  const tickets = await api.memberList({ page });
  const base = prefixLocale("/member/support", locale);
  return (
    <div className="mx-auto w-full max-w-pk-page">
      <ShellPageHeader
        title={labels.title}
        description={labels.description}
        actions={
          tickets.length ? (
            <PkButton asChild>
              <a href={`${base}/new`}>{labels.newRequest}</a>
            </PkButton>
          ) : null
        }
      />
      {tickets.length ? (
        <ul className="grid gap-3">
          {tickets.map((ticket) => (
            <li key={ticket.id} className={pkCardClass}>
              <a
                className="font-semibold text-pk-accent-text underline underline-offset-4 hover:no-underline"
                href={`${base}/${ticket.publicId}`}
              >
                {ticket.subject}
              </a>
              <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-pk-ink-muted">
                <span>{ticket.publicId}</span>
                <span>
                  {labels.categories[ticket.category] ??
                    labels.categories.other}
                </span>
                <PkTag>{labels.statuses[ticket.status]}</PkTag>
                <time dateTime={new Date(ticket.lastMessageAt).toISOString()}>
                  {relative(ticket.lastMessageAt, locale)}
                </time>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon="ticket"
          title={labels.emptyTitle}
          description={labels.emptyBody}
          action={
            <PkButton asChild>
              <a href={`${base}/new`}>{labels.newRequest}</a>
            </PkButton>
          }
        />
      )}
      <Pagination
        page={page}
        hasNext={tickets.length === 50}
        path={(n) => `${base}?page=${n}`}
        labels={labels}
      />
      {env.SUPPORT_INBOX_EMAIL && (
        <p className="my-4 text-sm text-pk-ink-muted">
          <a
            className="underline underline-offset-4 hover:no-underline"
            href={`mailto:${env.SUPPORT_INBOX_EMAIL}`}
          >
            {labels.alsoEmail.replace("{email}", env.SUPPORT_INBOX_EMAIL)}
          </a>
        </p>
      )}
    </div>
  );
}
export async function NewSupportRequest(props: SupportPageProps) {
  const { locale, labels, viewer } = await context(props);
  return (
    <div className="mx-auto w-full max-w-pk-page">
      <ShellPageHeader
        title={labels.newRequest}
        description={labels.description}
        eyebrow={
          await SectionBreadcrumb({
            locale,
            parent: { area: "member", id: "support" },
            current: labels.newRequest,
          })
        }
      />
      <SupportFormMessages locale={locale}>
        <SupportForm
          mode="new"
          owner={viewer.userId}
          email={viewer.email}
          locale={locale}
          labels={labels}
        />
      </SupportFormMessages>
    </div>
  );
}
export async function SupportDetail(props: SupportPageProps) {
  const {
    locale,
    publicId: rawPublicId,
    viewer,
    labels,
    api,
  } = await context(props);
  const publicId = rawPublicId?.toUpperCase();
  if (!supportPublicId.safeParse(publicId).success || !publicId) notFound();
  const detail = await api.memberDetail({ publicId }).catch((error) => {
    if (
      error instanceof TRPCError &&
      (error.code === "NOT_FOUND" || error.code === "FORBIDDEN")
    )
      notFound();
    throw error;
  });
  const { ticket, messages } = detail;
  return (
    <div className="mx-auto flex w-full max-w-pk-page flex-col gap-6">
      <ShellPageHeader
        className="mb-0 sm:mb-0"
        title={ticket.subject}
        description={<bdi dir="ltr">{ticket.publicId}</bdi>}
        eyebrow={
          await SectionBreadcrumb({
            locale,
            parent: { area: "member", id: "support" },
            current: ticket.publicId,
          })
        }
        actions={
          <>
            <PkTag>{labels.statuses[ticket.status]}</PkTag>
            <PkTag>
              {labels.categories[ticket.category] ?? labels.categories.other}
            </PkTag>
          </>
        }
      />
      <SupportThread messages={messages} locale={locale} labels={labels} />
      {ticket.status === "closed" ? (
        <div className={`${pkCardClass} space-y-3`}>
          <p className="text-pk-ink-muted">{labels.closed}</p>
          <PkButton asChild>
            <a href={prefixLocale("/member/support/new", locale)}>
              {labels.newRequest}
            </a>
          </PkButton>
        </div>
      ) : (
        <div className="space-y-4">
          <SupportFormMessages locale={locale}>
            <SupportForm
              mode="member"
              publicId={publicId}
              owner={viewer.userId}
              locale={locale}
              labels={labels}
            />
          </SupportFormMessages>
          {ticket.status !== "resolved" && (
            <ResolveSupport publicId={publicId} labels={labels} />
          )}
        </div>
      )}
    </div>
  );
}
