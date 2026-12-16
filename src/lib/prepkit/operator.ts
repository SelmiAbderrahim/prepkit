import "server-only";

import { env } from "@/lib/env";

import { LANDING_FOUNDER } from "./founder";
import {
  OPERATOR_ENV_FIELDS,
  type OperatorField,
  missingOperatorEnv,
} from "./operator-fields";

/**
 * The one typed operator config (prompt 62 P0-2). Legal pages, Contact,
 * Terms and About read operator facts from here.
 *
 * A missing fact is `null` and is simply not rendered on public pages:
 * public output never says a value is unconfirmed. The production deploy
 * cannot start without every fact (`productionDeployProblems` in
 * `src/lib/env.ts` and `node scripts/check-prepkit-legal.mjs --deploy-env`).
 *
 * Maintainers come from the same reviewed source as the homepage builder
 * credit, so About and the homepage never disagree.
 */
export type OperatorConfig = Record<OperatorField, string | null> & {
  maintainers: ReadonlyArray<{
    name: string;
    profiles: ReadonlyArray<{ label: string; href: string }>;
  }>;
};

/** `env` or any env-shaped record; non-string values count as missing. */
type EnvSource = object;

function read(source: EnvSource, key: string): string | null {
  const value = (source as Record<string, unknown>)[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * Prompt 70 P0-1 hardening: link-valued facts render as `href`, so only an
 * http(s) URL counts as set. Env validation accepts any `z.string().url()`;
 * it is not tightened here, so a running deploy keeps booting.
 */
export function webUrlOrNull(value: string | null): string | null {
  if (!value) return null;
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:" ? value : null;
  } catch {
    return null;
  }
}

export function operatorConfig(source: EnvSource = env): OperatorConfig {
  const facts = Object.fromEntries(
    Object.entries(OPERATOR_ENV_FIELDS).map(([field, key]) => [
      field,
      read(source, key),
    ]),
  ) as Record<OperatorField, string | null>;
  facts.dmca = webUrlOrNull(facts.dmca);
  facts.sourceRepositoryUrl = webUrlOrNull(facts.sourceRepositoryUrl);
  return {
    ...facts,
    maintainers: [
      { name: LANDING_FOUNDER.name, profiles: LANDING_FOUNDER.profiles },
    ],
  };
}

/** Env variable names the operator still has to supply. */
export function missingOperatorFacts(source: EnvSource = env): string[] {
  return missingOperatorEnv(
    Object.fromEntries(
      Object.values(OPERATOR_ENV_FIELDS).map((key) => [
        key,
        read(source, key) ?? undefined,
      ]),
    ),
  );
}
