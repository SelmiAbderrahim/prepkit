/**
 * Social sign-in providers PrepKit can offer next to the magic link. Which
 * ones are live is decided on the server from configured credentials
 * (`src/server/auth/social-providers.ts`); this module only names them, so
 * client code can import it.
 */
export const SOCIAL_PROVIDERS = ["github", "google"] as const;
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];
