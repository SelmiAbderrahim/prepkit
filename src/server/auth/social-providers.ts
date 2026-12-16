import "server-only";

import { env } from "@/lib/env";
import {
  SOCIAL_PROVIDERS,
  type SocialProvider,
} from "@/lib/prepkit/social-providers";

type Credentials = { clientId: string; clientSecret: string };

type ProviderEnv = {
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
};

/**
 * better-auth `socialProviders` for every provider whose id AND secret are
 * configured. A half-configured provider is left out entirely, so it never
 * renders a button that would fail at the provider.
 */
export function socialProviderConfig(
  source: ProviderEnv = env,
): Partial<Record<SocialProvider, Credentials>> {
  const pairs: Record<
    SocialProvider,
    [string | undefined, string | undefined]
  > = {
    github: [source.GITHUB_CLIENT_ID, source.GITHUB_CLIENT_SECRET],
    google: [source.GOOGLE_CLIENT_ID, source.GOOGLE_CLIENT_SECRET],
  };
  const config: Partial<Record<SocialProvider, Credentials>> = {};
  for (const provider of SOCIAL_PROVIDERS) {
    const [clientId, clientSecret] = pairs[provider];
    if (clientId && clientSecret) config[provider] = { clientId, clientSecret };
  }
  return config;
}

/** Providers to offer, in display order (GitHub first for developers). */
export function enabledSocialProviders(
  source: ProviderEnv = env,
): SocialProvider[] {
  const config = socialProviderConfig(source);
  return SOCIAL_PROVIDERS.filter((provider) => provider in config);
}
