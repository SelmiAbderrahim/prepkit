import { getTranslations, setRequestLocale } from "next-intl/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { type ReactNode, Suspense } from "react";

import { GuideMount } from "@/components/prepkit/guide/guide-mount";
import { GuidePaletteGroup } from "@/components/prepkit/guide/guide-palette-group";
import { MemberShell } from "@/components/prepkit/shell/member-shell";
import { type Locale, parseLocale } from "@/lib/i18n/config";
import { isFeatureOn } from "@/lib/prepkit/features";
import {
  PREPKIT_PATHS,
  SIDEBAR_COLLAPSED_KEY,
  authFlowHref,
  safeReturnPath,
} from "@/lib/prepkit/shell";
import {
  currentRequestPath,
  getShellViewer,
} from "@/server/prepkit/shell-viewer";

/**
 * Member shell guard. The session is validated on the server for every
 * request. No session sends the visitor to sign in; a cookie whose session
 * has ended goes to the session-expired recovery screen. Both carry a
 * validated return path to this exact page.
 */
export default async function MemberLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: Locale = parseLocale(raw);
  setRequestLocale(locale);
  const viewer = await getShellViewer();
  if (viewer.status !== "member") {
    const next = safeReturnPath(await currentRequestPath(), locale);
    redirect(
      authFlowHref(
        locale,
        viewer.expired ? PREPKIT_PATHS.sessionExpired : PREPKIT_PATHS.signIn,
        next,
      ),
    );
  }
  const sidebarCollapsed =
    (await cookies()).get(SIDEBAR_COLLAPSED_KEY)?.value !== "0";
  const guideWords = await getTranslations({
    locale,
    namespace: "prepkit.guide.launcher",
  });
  return (
    <MemberShell
      locale={locale}
      email={viewer.email}
      preferredLocale={viewer.preferredLocale ?? null}
      sidebarCollapsed={sidebarCollapsed}
      paletteExtra={<GuidePaletteGroup />}
    >
      {children}
      <Suspense fallback={null}>
        <GuideMount
          userId={viewer.userId}
          locale={locale}
          features={{ targetedPrep: isFeatureOn("targetedPrep") }}
          label={guideWords("label")}
          name={guideWords("open")}
        />
      </Suspense>
    </MemberShell>
  );
}
