import { getTranslations } from "next-intl/server";

import type { Locale } from "@/lib/i18n/config";
import type { SocialProvider } from "@/lib/prepkit/social-providers";

import {
  type SocialSignInConfig,
  SocialSignInSection,
} from "./social-sign-in-buttons";

/**
 * Serializable social sign-in setup for client surfaces (dialogs, forms)
 * that render the buttons with their own `next`. Null when no provider is
 * configured, so callers simply render nothing.
 */
export async function socialSignInConfig(
  locale: Locale,
  providers: readonly SocialProvider[],
): Promise<SocialSignInConfig | null> {
  if (providers.length === 0) return null;
  const t = await getTranslations({
    locale,
    namespace: "prepkit.account.signIn.social",
  });
  return {
    providers: [...providers],
    labels: {
      github: t("github"),
      google: t("google"),
      failed: t("failed"),
      orEmail: t("orEmail"),
    },
  };
}

/** Server entry: the buttons plus the "or continue with email" divider. */
export async function SocialSignIn({
  locale,
  providers,
  next,
  divider = true,
}: {
  locale: Locale;
  providers: readonly SocialProvider[];
  next: string | null;
  divider?: boolean;
}) {
  const config = await socialSignInConfig(locale, providers);
  if (!config) return null;
  return (
    <SocialSignInSection
      locale={locale}
      config={config}
      next={next}
      divider={divider}
    />
  );
}
