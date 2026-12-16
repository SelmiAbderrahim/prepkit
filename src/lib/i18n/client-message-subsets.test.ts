// @vitest-environment node
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import type { AbstractIntlMessages } from "next-intl";
import { describe, expect, it } from "vitest";

import { detailClientMessages } from "./detail-messages";
import { memberClientMessages } from "./member-messages";
import { practiceClientMessages } from "./practice-messages";

/**
 * Prompt 70 P0-3: a page that hands its client components a picked subset of
 * the catalog must hand them every namespace they look up. The practice page
 * is also rendered under strict lookups for every switch combination in
 * `src/components/prepkit/interview/practice.test.tsx`; this static check
 * covers every page that builds a subset, in all 8 locales:
 *
 *   - it follows the page's imports to every `"use client"` module,
 *   - reads each `useTranslations("<namespace>")` literal,
 *   - and requires that namespace to resolve in the page's subset.
 *
 * `GATED` names lookups that render only behind a feature switch the page
 * also uses to add the namespace; each entry says which switch.
 */
const locales = ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"] as const;
const catalogs = Object.fromEntries(
  locales.map((locale) => [
    locale,
    JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")),
  ]),
) as Record<string, AbstractIntlMessages>;

const SRC = path.resolve("src");

function resolveImport(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = path.join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null;
  for (const candidate of [
    base,
    `${base}.tsx`,
    `${base}.ts`,
    path.join(base, "index.tsx"),
    path.join(base, "index.ts"),
  ])
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  return null;
}

const IMPORT = /(?:import|export)\s[^;]*?from\s+["']([^"']+)["']/gs;
const DYNAMIC = /import\(\s*["']([^"']+)["']\s*\)/g;
const USE_T = /useTranslations\(\s*["']([^"']+)["']\s*\)/g;

/** Client namespaces reachable from a server page, with the file using each. */
function clientNamespaces(entry: string): Map<string, string> {
  const seen = new Set<string>();
  const found = new Map<string, string>();
  const visit = (file: string, inClient: boolean) => {
    const key = `${file}:${inClient}`;
    if (seen.has(key)) return;
    seen.add(key);
    const text = readFileSync(file, "utf8");
    if (/\.test\.tsx?$/.test(file)) return;
    // Server-only modules never run in the browser bundle.
    if (/^import\s+["']server-only["']/m.test(text)) return;
    const client =
      inClient ||
      /^\s*["']use client["']/.test(text.replace(/^\/\*[\s\S]*?\*\/\s*/, ""));
    if (client)
      for (const match of text.matchAll(USE_T))
        if (!found.has(match[1] as string))
          found.set(match[1] as string, path.relative(SRC, file));
    for (const pattern of [IMPORT, DYNAMIC])
      for (const match of text.matchAll(pattern)) {
        const target = resolveImport(file, match[1] as string);
        if (target && /\.(tsx?|ts)$/.test(target)) visit(target, client);
      }
  };
  visit(entry, false);
  return found;
}

function resolves(subset: AbstractIntlMessages, namespace: string) {
  const value = namespace
    .split(".")
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === "object"
          ? (node as Record<string, unknown>)[part]
          : undefined,
      subset,
    );
  return value !== undefined && value !== null;
}

const page = (route: string) =>
  path.join(SRC, "app/[locale]/(prepkit)", route, "page.tsx");

type Case = {
  name: string;
  entry: string;
  subset: (messages: AbstractIntlMessages) => AbstractIntlMessages;
  /** Namespace → why it may be absent from this subset. */
  gated?: Record<string, string>;
};

const component = (file: string) => path.join(SRC, "components/prepkit", file);

const allOn = { targetedPrep: true, aiRounds: true, weaknessLoop: true };
const CASES: Case[] = [
  {
    name: "/member/interviews (every switch on)",
    entry: page("member/interviews"),
    subset: (m) => practiceClientMessages(m, allOn),
  },
  {
    name: "/member/interviews (every switch off)",
    entry: page("member/interviews"),
    subset: (m) =>
      practiceClientMessages(m, {
        targetedPrep: false,
        aiRounds: false,
        weaknessLoop: false,
      }),
    gated: {
      "prepkit.jobs.entry":
        "JobSourceCard renders only with jobHref (targetedPrep)",
      "prepkit.jobs.practice":
        "JobBackLink renders only with jobs (targetedPrep)",
      "prepkit.rounds.entry":
        "RoundCards render only with roundsHref (aiRounds)",
      "prepkit.reportFoot":
        "the report foot renders only with drills (weaknessLoop)",
      "prepkit.upgrade":
        "UpgradeSheet renders only inside the report foot (weaknessLoop)",
      "prepkit.billing":
        "UpgradeSheet renders only inside the report foot (weaknessLoop)",
    },
  },
  {
    name: "/member/ai-rounds/[slug]",
    entry: page("member/ai-rounds/[slug]"),
    subset: (m) => memberClientMessages(m, ["rounds", "jobs", "reportFoot"]),
  },
  {
    name: "/member/drills",
    entry: page("member/drills"),
    subset: (m) => memberClientMessages(m, ["drills"]),
  },
  {
    name: "/member/drills/[id]",
    entry: page("member/drills/[id]"),
    subset: (m) => memberClientMessages(m, ["drills", "jobs"]),
  },
  {
    name: "/member/jobs/new",
    entry: page("member/jobs/new"),
    subset: (m) => memberClientMessages(m, ["jobs", "companies"]),
  },
  {
    name: "/member/jobs/[id]",
    entry: page("member/jobs/[id]"),
    subset: (m) => memberClientMessages(m, ["jobs", "detail"]),
  },
  {
    // Prompt 70 P1-1: the search results' save toggles get only the
    // `favorite` and `states` groups of `prepkit.detail.actions`.
    name: "/search result cards (save toggles)",
    entry: component("listing-card-list.tsx"),
    subset: (m) => detailClientMessages(m, ["actions"], ["favorite", "states"]),
  },
];

describe("client message subsets (prompt 70 P0-3)", () => {
  for (const testCase of CASES) {
    const namespaces = clientNamespaces(testCase.entry);

    it(`${testCase.name}: finds the client lookups it checks`, () => {
      expect(namespaces.size).toBeGreaterThan(0);
    });

    it.each(locales)(
      `${testCase.name}: every client lookup resolves in %s`,
      (locale) => {
        const subset = testCase.subset(
          catalogs[locale] as AbstractIntlMessages,
        );
        const missing = [...namespaces]
          .filter(([namespace]) => !resolves(subset, namespace))
          .filter(([namespace]) => !testCase.gated?.[namespace])
          .map(([namespace, file]) => `${namespace} (${file})`);
        expect(missing).toEqual([]);
      },
    );
  }

  it("keeps every gated exception real: each is absent from that subset", () => {
    for (const testCase of CASES)
      for (const namespace of Object.keys(testCase.gated ?? {}))
        expect(
          resolves(
            testCase.subset(catalogs.en as AbstractIntlMessages),
            namespace,
          ),
          `${testCase.name}: ${namespace}`,
        ).toBe(false);
  });
});

describe("root client bundle (prompt 70 P1-2)", () => {
  it.each(locales)(
    "%s: every client lookup into the trimmed sections resolves",
    async (locale) => {
      const { catalogIndex, findMissingMessages } = await import(
        "../../../scripts/guard-missing-messages.mjs"
      );
      const { prepkitClientMessages } = await import("./client-messages");
      const index = catalogIndex(
        prepkitClientMessages(catalogs[locale] as AbstractIntlMessages),
      );
      const { execSync } = await import("node:child_process");
      const files = execSync(
        "grep -rlE 'useTranslations\\(\"prepkit(\\.(directory|search))?\"\\)' src --include=*.tsx",
        { encoding: "utf8" },
      )
        .split("\n")
        .filter((file) => file && !/\.test\.tsx$/.test(file))
        .filter((file) =>
          /^\s*["']use client["']/m.test(readFileSync(file, "utf8")),
        );
      expect(files.length).toBeGreaterThan(0);
      const problems = files.flatMap((file) =>
        findMissingMessages(file, readFileSync(file, "utf8"), index)
          .filter((item: { key: string }) =>
            /^prepkit\.(directory|search)\./.test(item.key),
          )
          .map((item: { key: string }) => `${file}: ${item.key}`),
      );
      expect(problems).toEqual([]);
    },
  );
});
