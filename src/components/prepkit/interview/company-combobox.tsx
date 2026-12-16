"use client";

import type { PracticeCompany } from "@/lib/prepkit/interview-ui";
import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { PkButton } from "../button";
import { PracticeChipCheck, practiceChipClass } from "./choice-group";
import { practiceControl } from "./setup-question-step";

export function CompanyCombobox({
  companies,
  value,
  onChange,
}: {
  companies: PracticeCompany[];
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useTranslations("prepkit.practice");
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const selected = companies.find((company) => company.id === value);
  const filtered = companies.filter((company) =>
    company.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  const close = () => {
    setOpen(false);
    setQuery("");
    setActive(-1);
  };
  const choose = (company: PracticeCompany) => {
    onChange(company.id);
    close();
    input.current?.focus();
  };
  return (
    <div className="relative min-w-0 space-y-2">
      <label htmlFor={id} className="block font-medium">
        {t("company")}
      </label>
      <input
        ref={input}
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={
          open && active >= 0 && filtered[active]
            ? `${id}-option-${active}`
            : undefined
        }
        autoComplete="off"
        className={practiceControl}
        value={open ? query : (selected?.name ?? "")}
        placeholder={t("wizard.companyPlaceholder")}
        onFocus={(event) => event.currentTarget.select()}
        onClick={() => {
          setOpen(true);
          setActive(-1);
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onBlur={(event) => {
          if (!event.currentTarget.parentElement?.contains(event.relatedTarget))
            close();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" || event.key === "Tab") {
            close();
            return;
          }
          if (event.key === "Enter" && open) {
            event.preventDefault();
            if (filtered[active]) choose(filtered[active]);
            return;
          }
          if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
            event.preventDefault();
            setOpen(true);
            const next =
              event.key === "Home"
                ? 0
                : event.key === "End"
                  ? filtered.length - 1
                  : Math.max(
                      0,
                      Math.min(
                        filtered.length - 1,
                        active + (event.key === "ArrowDown" ? 1 : -1),
                      ),
                    );
            setActive(next);
            document
              .getElementById(`${id}-option-${next}`)
              ?.scrollIntoView?.({ block: "nearest" });
          }
        }}
      />
      {/* P1-17: the same chip control whether or not it is pressed. */}
      <PkButton
        variant="secondary"
        className={practiceChipClass}
        aria-pressed={!value}
        onClick={() => {
          onChange("");
          close();
        }}
      >
        <PracticeChipCheck pressed={!value} />
        {t("wizard.noCompany")}
      </PkButton>
      {open ? (
        <div className="absolute inset-x-0 top-[4.5rem] z-20 max-h-60 overflow-y-auto rounded-pk border border-pk-line bg-pk-surface p-1 shadow-pk-sm">
          <div
            id={`${id}-list`}
            role="listbox"
            tabIndex={-1}
            aria-label={t("company")}
          >
            {filtered.map((company, index) => (
              <div
                key={company.id}
                id={`${id}-option-${index}`}
                role="option"
                tabIndex={-1}
                aria-selected={company.id === value}
                className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-pk px-3 py-2 ${active === index ? "bg-pk-accent-soft" : ""}`}
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => setActive(index)}
                onClick={() => choose(company)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    choose(company);
                  }
                }}
              >
                <span
                  aria-hidden
                  className="flex size-8 shrink-0 items-center justify-center rounded-full bg-pk-sunken text-xs font-semibold"
                >
                  {company.name.slice(0, 2).toLocaleUpperCase()}
                </span>
                <bdi className="min-w-0 truncate">{company.name}</bdi>
              </div>
            ))}
          </div>
          {!filtered.length ? (
            <p role="status" className="p-3 text-sm text-pk-ink-muted">
              {t("wizard.noCompanies")}
            </p>
          ) : null}
        </div>
      ) : (
        <div
          hidden
          id={`${id}-list`}
          role="listbox"
          tabIndex={-1}
          aria-label={t("company")}
        />
      )}
    </div>
  );
}
