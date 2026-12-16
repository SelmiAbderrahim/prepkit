"use client";

import { cn } from "@/lib/utils";

import { pkCheckboxClass } from "./choice";
import { FacetFormEnhancer } from "./facet-form-enhancer";

/** One facet value as the rail shows it, already localized. */
export type FacetRailRow = {
  id: string;
  value: string;
  label: string;
  checked: boolean;
  /** Localized figure shown on screen ("1,234"). */
  figure: string;
  /** Accessible count text ("1,234 results"). */
  countLabel: string;
};

export type FacetRailGroup = {
  key: string;
  legendId: string;
  title: string;
  rows: FacetRailRow[];
  more: { href: string; label: string } | null;
};

export type FacetRailModel = {
  formId: string;
  action: string;
  label: string;
  q?: string;
  sort?: string;
  groups: FacetRailGroup[];
  applyLabel: string;
  updatingLabel: string;
};

/**
 * Prompt 70 P1-1 (budget): the facet rail's markup, fed with a compact
 * localized model built on the server (`FacetFilterRail`), so the flight
 * payload carries the values instead of one element tree per row. The
 * native GET form, checkbox names and "Show more" links are unchanged and
 * work before hydration.
 */
export function FacetRailForm({
  model,
  className,
}: {
  model: FacetRailModel;
  className?: string;
}) {
  return (
    <form
      id={model.formId}
      method="get"
      action={model.action}
      aria-label={model.label}
      className={cn("flex flex-col gap-4", className)}
      data-pk-facets
    >
      {model.q ? <input type="hidden" name="q" value={model.q} /> : null}
      {model.sort ? (
        <input type="hidden" name="sort" value={model.sort} />
      ) : null}
      {model.groups.map((group) => (
        <details key={group.key} open className="pk-facet-group">
          <summary className="list-none">
            <span id={group.legendId}>{group.title}</span>
            <span aria-hidden className="pk-icon pk-icon-chevron-down" />
          </summary>
          <fieldset aria-labelledby={group.legendId} className="min-w-0">
            <ul className="flex flex-col">
              {group.rows.map((row) => (
                <li key={row.value}>
                  <label className="pk-choice-row pk-facet-row">
                    <span className="pk-choice-box">
                      <input
                        id={row.id}
                        type="checkbox"
                        name={group.key}
                        value={row.value}
                        defaultChecked={row.checked}
                        className={pkCheckboxClass}
                      />
                      <span
                        aria-hidden
                        className="pk-choice-check pk-icon pk-icon-check"
                      />
                    </span>
                    <span
                      className={
                        row.checked ? "pk-facet-label-on" : "pk-facet-label"
                      }
                    >
                      {row.label}
                    </span>
                    {/* Prompt 64 P1-8: the count is text once ("424
                        results"); the figure on screen is CSS content. */}
                    <span className="pk-facet-count">
                      <span className="sr-only">{row.countLabel}</span>
                      <span aria-hidden data-count={row.figure} />
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            {group.more ? (
              <a
                href={group.more.href}
                rel="nofollow"
                className="pk-facet-more"
                data-pk-facet-more={group.key}
              >
                {group.more.label}
              </a>
            ) : null}
          </fieldset>
        </details>
      ))}
      <FacetFormEnhancer
        formId={model.formId}
        applyLabel={model.applyLabel}
        updatingLabel={model.updatingLabel}
      />
    </form>
  );
}
