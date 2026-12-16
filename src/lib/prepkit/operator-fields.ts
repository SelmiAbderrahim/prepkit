/**
 * Operator facts every public legal page depends on (prompt 62 P0-2), keyed
 * by the env variable that supplies each one. Dependency-free on purpose:
 * `src/lib/env.ts` (production boot guard), `src/lib/prepkit/operator.ts`
 * (rendering) and `scripts/check-prepkit-legal.mjs` (deploy preflight) all
 * read this one list, so they can never disagree about what is required.
 *
 * Prompt 71 P2.1 splits the list: a production deploy needs every
 * `REQUIRED_OPERATOR_ENV_FIELDS` fact; `OPTIONAL_OPERATOR_ENV_FIELDS` may stay
 * unset (the pages then leave them out with no dangling label).
 *
 * The repository holds none of these values. Each must come from the
 * operator; nothing here may be guessed or defaulted.
 */
export const REQUIRED_OPERATOR_ENV_FIELDS = {
  entity: "PREPKIT_LEGAL_ENTITY",
  legalForm: "PREPKIT_LEGAL_FORM",
  registration: "PREPKIT_LEGAL_REGISTRATION",
  country: "PREPKIT_LEGAL_COUNTRY",
  address: "PREPKIT_LEGAL_ADDRESS",
  law: "PREPKIT_GOVERNING_LAW",
  privacyEmail: "PREPKIT_PRIVACY_EMAIL",
  securityEmail: "PREPKIT_SECURITY_EMAIL",
  supportEmail: "PREPKIT_SUPPORT_EMAIL",
  dmca: "PREPKIT_DMCA_AGENT_URL",
  hostingProvider: "PREPKIT_HOSTING_PROVIDER",
  hostingRegion: "PREPKIT_HOSTING_REGION",
} as const;

export const OPTIONAL_OPERATOR_ENV_FIELDS = {
  /** Integer minor units of `shareCapitalCurrency` (TND has 3 decimals). */
  shareCapital: "PREPKIT_LEGAL_SHARE_CAPITAL",
  shareCapitalCurrency: "PREPKIT_LEGAL_SHARE_CAPITAL_CURRENCY",
  sourceRepositoryUrl: "PREPKIT_SOURCE_REPOSITORY_URL",
} as const;

/** Every operator fact, required first. */
export const OPERATOR_ENV_FIELDS = {
  ...REQUIRED_OPERATOR_ENV_FIELDS,
  ...OPTIONAL_OPERATOR_ENV_FIELDS,
} as const;

export type OperatorField = keyof typeof OPERATOR_ENV_FIELDS;
export type RequiredOperatorField = keyof typeof REQUIRED_OPERATOR_ENV_FIELDS;

/**
 * Required env variable names whose operator fact is missing or blank. An
 * unset optional fact never blocks a deploy and is not listed.
 */
export function missingOperatorEnv(
  source: Record<string, string | undefined>,
): string[] {
  return Object.values(REQUIRED_OPERATOR_ENV_FIELDS).filter(
    (key) => !source[key]?.trim(),
  );
}
