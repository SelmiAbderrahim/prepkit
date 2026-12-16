import { readFileSync } from "node:fs";

import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { OPERATOR_ENV_FIELDS } from "@/lib/prepkit/operator-fields";

/**
 * Prompt 70 P0-1/P0-2: legal pages promise operator details only when those
 * details render. Rendered with the real catalogs of all 8 locales, once with
 * every operator variable unset and once with every one set.
 */
const locales = ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"] as const;
type Locale = (typeof locales)[number];
const catalogs = Object.fromEntries(
  locales.map((locale) => [
    locale,
    JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")),
  ]),
) as Record<Locale, Record<string, unknown>>;

const state = vi.hoisted(() => ({
  env: {} as Record<string, string | undefined>,
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async ({
    locale,
    namespace,
  }: {
    locale: Locale;
    namespace: string;
  }) =>
    createTranslator({
      locale,
      messages: catalogs[locale],
      namespace: namespace as never,
    }),
}));
vi.mock("@/lib/env", () => ({
  get env() {
    return state.env;
  },
}));

import { LegalPage } from "./page";

const SET: Record<string, string> = {
  PREPKIT_LEGAL_ENTITY: "Example Operator Ltd",
  PREPKIT_LEGAL_ADDRESS: "1 Example Street, Example City",
  PREPKIT_GOVERNING_LAW: "Example law",
  PREPKIT_PRIVACY_EMAIL: "privacy@example.invalid",
  PREPKIT_SECURITY_EMAIL: "security@example.invalid",
  PREPKIT_SUPPORT_EMAIL: "support@example.invalid",
  PREPKIT_DMCA_AGENT_URL: "https://dmca.example.invalid/agent",
  PREPKIT_HOSTING_PROVIDER: "Example Hosting",
  PREPKIT_HOSTING_REGION: "Example Region",
  PREPKIT_SOURCE_REPOSITORY_URL: "https://source.example.invalid/prepkit",
  PREPKIT_LEGAL_FORM: "SARL (société à responsabilité limitée)",
  PREPKIT_LEGAL_REGISTRATION: "RNE 0000000X",
  PREPKIT_LEGAL_COUNTRY: "TN",
  PREPKIT_LEGAL_SHARE_CAPITAL: "15000000",
  PREPKIT_LEGAL_SHARE_CAPITAL_CURRENCY: "TND",
};

const OPERATOR_PAGES = [
  "legal-notice",
  "contact",
  "privacy",
  "terms",
  "takedown",
  "security",
  "open-source",
  "about",
  "sub-processors",
] as const;

async function html(locale: Locale, slug: (typeof OPERATOR_PAGES)[number]) {
  return renderToStaticMarkup(await LegalPage({ locale, slug }));
}

beforeEach(() => {
  state.env = {};
});

describe("operator facts on public legal pages (prompt 70 P0-1/P0-2)", () => {
  it("covers every operator variable in the fixture", () => {
    expect(Object.keys(SET).sort()).toEqual(
      Object.values(OPERATOR_ENV_FIELDS).sort(),
    );
  });

  it.each(locales)(
    "%s: with every fact unset, no page promises or names a missing detail",
    async (locale) => {
      const ui = (
        catalogs[locale].prepkit as never as {
          legal: { ui: Record<string, string> };
        }
      ).legal.ui;
      for (const slug of OPERATOR_PAGES) {
        const page = await html(locale, slug);
        expect(page, slug).not.toContain("data-legal-operator");
        expect(page, slug).not.toContain("mailto:");
        expect(page, slug).not.toContain(ui.contactHeading);
        expect(page, slug).not.toContain("example.invalid");
        if (locale === "en") {
          // No sentence that points at contacts or operator details below.
          expect(page, slug).not.toMatch(
            /(?:contacts?|details|entity|repository link|region review|governing law)[^.<]*\bbelow\b/i,
          );
        }
      }
    },
  );

  it.each(locales)(
    "%s: with every fact set, every value renders with bidi isolation",
    async (locale) => {
      state.env = { ...SET };
      const contact = await html(locale, "contact");
      for (const key of [
        "PREPKIT_LEGAL_ENTITY",
        "PREPKIT_GOVERNING_LAW",
        "PREPKIT_PRIVACY_EMAIL",
        "PREPKIT_SECURITY_EMAIL",
        "PREPKIT_SUPPORT_EMAIL",
        "PREPKIT_DMCA_AGENT_URL",
      ])
        expect(contact, key).toContain(SET[key]);
      expect(contact).toContain(SET.PREPKIT_LEGAL_ADDRESS);
      for (const email of [
        SET.PREPKIT_PRIVACY_EMAIL,
        SET.PREPKIT_SECURITY_EMAIL,
        SET.PREPKIT_SUPPORT_EMAIL,
      ])
        expect(contact).toContain(
          `href="mailto:${email}" dir="ltr">${email}</a>`,
        );
      expect(contact).toContain(
        `href="${SET.PREPKIT_DMCA_AGENT_URL}" dir="ltr">`,
      );
      expect(contact).toContain(`<bdi>${SET.PREPKIT_LEGAL_ENTITY}</bdi>`);

      const privacy = await html(locale, "privacy");
      expect(privacy).toContain('data-legal-operator="controller"');
      expect(privacy).toContain(`<bdi>${SET.PREPKIT_LEGAL_ENTITY}</bdi>`);
      expect(privacy).toContain(`<bdi>${SET.PREPKIT_LEGAL_ADDRESS}</bdi>`);

      const terms = await html(locale, "terms");
      expect(terms).toContain('data-legal-operator="entity"');
      expect(terms).toContain(`<bdi>${SET.PREPKIT_LEGAL_ENTITY}</bdi>`);

      const takedown = await html(locale, "takedown");
      // Prompt 71 P2.4: no claimed designated agent; notices go to support.
      expect(takedown).toContain('data-legal-operator="takedown-route"');
      expect(takedown).toContain(
        `href="mailto:${SET.PREPKIT_SUPPORT_EMAIL}" dir="ltr">${SET.PREPKIT_SUPPORT_EMAIL}</a>`,
      );
      expect(takedown).not.toContain('data-legal-operator="dmca"');
      expect(await html(locale, "security")).toContain(
        `mailto:${SET.PREPKIT_SECURITY_EMAIL}`,
      );
      for (const slug of ["open-source", "about"] as const)
        expect(await html(locale, slug), slug).toContain(
          SET.PREPKIT_SOURCE_REPOSITORY_URL,
        );
      const processors = await html(locale, "sub-processors");
      for (const key of ["PREPKIT_HOSTING_PROVIDER", "PREPKIT_HOSTING_REGION"])
        expect(processors, key).toContain(`<bdi>${SET[key]}</bdi>`);
    },
  );

  it.each(locales)(
    "%s: a missing entity falls back to the support address only when it is set",
    async (locale) => {
      state.env = { PREPKIT_SUPPORT_EMAIL: SET.PREPKIT_SUPPORT_EMAIL };
      for (const slug of ["privacy", "terms"] as const) {
        const page = await html(locale, slug);
        expect(page, slug).toContain('data-legal-operator="fallback"');
        expect(page, slug).toContain(
          `href="mailto:${SET.PREPKIT_SUPPORT_EMAIL}" dir="ltr">${SET.PREPKIT_SUPPORT_EMAIL}</a>`,
        );
        expect(page, slug).not.toContain('data-legal-operator="controller"');
      }
      // The entity alone does not name a controller without its address.
      state.env = { PREPKIT_LEGAL_ENTITY: SET.PREPKIT_LEGAL_ENTITY };
      const privacy = await html(locale, "privacy");
      expect(privacy).not.toContain("data-legal-operator");
      expect(privacy).not.toContain(SET.PREPKIT_LEGAL_ENTITY);
    },
  );
});

const CATALOG_UI = (locale: Locale) =>
  (
    catalogs[locale].prepkit as never as {
      legal: { ui: Record<string, string> };
    }
  ).legal.ui;

describe("legal notice and analytics disclosures (prompt 71 P2)", () => {
  it.each(locales)(
    "%s: renders every legal-notice fact with bidi isolation",
    async (locale) => {
      state.env = { ...SET };
      const page = await html(locale, "legal-notice");
      const ui = CATALOG_UI(locale);
      expect(page).toContain('data-legal-operator="notice"');
      expect(page).toContain('data-legal-operator="defined-terms"');
      expect(page).toContain(
        `<bdi lang="fr" dir="ltr">${SET.PREPKIT_LEGAL_FORM}</bdi>`,
      );
      expect(page).toContain(
        `<bdi dir="ltr">${SET.PREPKIT_LEGAL_REGISTRATION}</bdi>`,
      );
      expect(page).toContain(
        `<bdi dir="ltr">${SET.PREPKIT_LEGAL_ADDRESS}</bdi>`,
      );
      expect(page).toContain(`<bdi>${SET.PREPKIT_LEGAL_ENTITY}</bdi>`);
      expect(page).toContain(`<bdi>${SET.PREPKIT_HOSTING_PROVIDER}</bdi>`);
      expect(page).toContain(`<bdi>${SET.PREPKIT_HOSTING_REGION}</bdi>`);
      expect(page).toContain(`<bdi>${SET.PREPKIT_GOVERNING_LAW}</bdi>`);
      for (const key of [
        "legalNoticeHeading",
        "legalForm",
        "registration",
        "country",
        "shareCapital",
        "registeredAddress",
        "contactEmail",
        "hostingRegion",
      ])
        expect(page, key).toContain(ui[key]);
      // 15,000,000 millimes is 15,000 TND, formatted for the locale.
      const capital = new Intl.NumberFormat(locale, {
        style: "currency",
        currency: "TND",
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      }).format(15000);
      expect(page).toContain(capital);
      const country = new Intl.DisplayNames([locale], { type: "region" }).of(
        "TN",
      );
      expect(page).toContain(country);
      // Organization JSON-LD names the legal entity.
      expect(page).toContain('"legalName":"Example Operator Ltd"');
      expect(page).toContain('"addressCountry":"TN"');
    },
  );

  it.each(locales)(
    "%s: with no facts, the legal notice shows no section that promises one",
    async (locale) => {
      const page = await html(locale, "legal-notice");
      const sections =
        (
          catalogs[locale].prepkit as never as {
            legal: {
              pages: Record<string, { sections: { heading: string }[] }>;
            };
          }
        ).legal.pages["legal-notice"]?.sections ?? [];
      expect(sections).toHaveLength(3);
      for (const section of sections)
        expect(page, section.heading).not.toContain(`>${section.heading}</h2>`);
      expect(page).not.toContain("<h2");
      expect(page).not.toContain("legalName");
    },
  );

  it.each(locales)(
    "%s: optional facts are left out without leaving a gap",
    async (locale) => {
      const {
        PREPKIT_LEGAL_SHARE_CAPITAL: _capital,
        PREPKIT_SOURCE_REPOSITORY_URL: _source,
        ...required
      } = SET;
      state.env = required;
      const page = await html(locale, "legal-notice");
      expect(page).not.toContain('data-legal-fact="shareCapital"');
      expect(page).toContain('data-legal-fact="registration"');
      for (const slug of ["open-source", "about"] as const) {
        const source = await html(locale, slug);
        expect(source, slug).toContain("data-legal-source-on-request");
        expect(source, slug).toContain(CATALOG_UI(locale).sourceOnRequest);
        expect(source, slug).not.toContain("source.example.invalid");
      }
    },
  );

  it.each(locales)(
    "%s: contact, privacy, terms and takedown link to the legal notice",
    async (locale) => {
      state.env = { ...SET };
      for (const slug of ["contact", "privacy", "terms", "takedown"] as const)
        expect(await html(locale, slug), slug).toContain(
          `href="/${locale}/legal/legal-notice" data-legal-notice-link=""`,
        );
      const contact = await html(locale, "contact");
      expect(contact).toContain(CATALOG_UI(locale).lawQualifier);
    },
  );
});
