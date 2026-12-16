"use client";

import type { Locale } from "@/lib/i18n/config";
import { localeConfigs } from "@/lib/i18n/config";
import {
  INTERVIEW_LANGUAGES,
  redactInterviewText,
} from "@/lib/prepkit/interview";
import type { PracticeCompany } from "@/lib/prepkit/interview-ui";
import { useTranslations } from "next-intl";
import { PkButton } from "../button";
import { PkSelect } from "../choice";
import { PracticeChipCheck, practiceChipClass } from "./choice-group";
import { CompanyCombobox } from "./company-combobox";
import { PracticePolicy } from "./policy-panel";
import { practiceControl } from "./setup-question-step";

export function SetupSettingsStep({
  language,
  onLanguage,
  companies,
  companyId,
  onCompany,
  role,
  onRole,
  locale,
}: {
  language: Locale;
  onLanguage: (language: Locale) => void;
  companies: PracticeCompany[];
  companyId: string;
  onCompany: (id: string) => void;
  role: string;
  onRole: (role: string) => void;
  locale: Locale;
}) {
  const t = useTranslations("prepkit.practice");
  const company = companies.find((item) => item.id === companyId);
  return (
    <div className="min-w-0 space-y-5">
      <div className="min-w-0 space-y-3">
        <CompanyCombobox
          companies={companies}
          value={companyId}
          onChange={onCompany}
        />
        {/* P1-9: the policy sits right under the company it describes. */}
        {company ? <PracticePolicy company={company} locale={locale} /> : null}
      </div>
      <div className="space-y-2">
        <label htmlFor="practice-role" className="block font-medium">
          {t("role")}
        </label>
        <input
          id="practice-role"
          className={practiceControl}
          placeholder={t("wizard.rolePlaceholder")}
          maxLength={120}
          value={role}
          onChange={(event) => onRole(redactInterviewText(event.target.value))}
        />
        <div
          className="flex flex-wrap gap-2"
          aria-label={t("wizard.roleSuggestions")}
        >
          {(
            [
              "frontend",
              "backend",
              "fullstack",
              "ml",
              "sre",
              "data",
              "fde",
              "ai",
            ] as const
          ).map((suggestion) => {
            const pressed = role === t(`wizard.roles.${suggestion}`);
            return (
              <PkButton
                key={suggestion}
                variant="secondary"
                className={practiceChipClass}
                aria-pressed={pressed}
                onClick={() => onRole(t(`wizard.roles.${suggestion}`))}
              >
                <PracticeChipCheck pressed={pressed} />
                {t(`wizard.roles.${suggestion}`)}
              </PkButton>
            );
          })}
        </div>
      </div>
      <div className="max-w-xs">
        <label htmlFor="practice-language" className="block font-medium">
          {t("language")}
        </label>
        <PkSelect
          id="practice-language"
          className="mt-2"
          value={language}
          onChange={(event) => onLanguage(event.target.value as Locale)}
        >
          {INTERVIEW_LANGUAGES.map((value) => (
            <option key={value} value={value}>
              {localeConfigs[value].name}
            </option>
          ))}
        </PkSelect>
      </div>
    </div>
  );
}
