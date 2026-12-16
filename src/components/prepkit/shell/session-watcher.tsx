"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import * as React from "react";

import { authClient } from "@/lib/auth-client";
import type { Locale } from "@/lib/i18n/config";
import { clearInterviewTabKey } from "@/lib/prepkit/anonymous-state";
import {
  PREPKIT_PATHS,
  authFlowHref,
  safeReturnPath,
} from "@/lib/prepkit/shell";

const CHECK_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Detects a session that ends while a private page is open (expiry, sign-out
 * in another tab) and moves to the session-expired recovery screen with a
 * validated return path. It checks when the tab regains focus and every five
 * minutes. A network failure is not treated as expiry. An ended session also
 * removes a provider key the member chose to keep for this tab.
 */
export function SessionWatcher({ locale }: { locale: Locale }) {
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const params = useSearchParams();
  const query = params?.toString() ?? "";
  const location = `${pathname}${query ? `?${query}` : ""}`;
  const redirecting = React.useRef(false);

  React.useEffect(() => {
    let cancelled = false;
    const check = async () => {
      if (redirecting.current || document.visibilityState === "hidden") return;
      try {
        const result = await authClient.getSession();
        if (cancelled || result.error) return;
        if (!result.data) {
          redirecting.current = true;
          // A provider key kept for this tab belongs to a session that has
          // ended; the member's saved practice work stays.
          clearInterviewTabKey();
          router.replace(
            authFlowHref(
              locale,
              PREPKIT_PATHS.sessionExpired,
              safeReturnPath(location, locale),
            ),
          );
        }
      } catch {
        // Offline or transient: keep the page; the next check retries.
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    const timer = window.setInterval(check, CHECK_INTERVAL_MS);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.clearInterval(timer);
    };
  }, [locale, location, router]);

  return null;
}
