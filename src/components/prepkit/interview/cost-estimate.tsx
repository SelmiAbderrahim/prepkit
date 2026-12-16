"use client";

import {
  INTERVIEW_COST_ASSUMPTIONS,
  type InterviewModelOption,
  estimateInterviewCost,
  estimateReportRetry,
} from "@/lib/prepkit/interview";
import { useTranslations } from "next-intl";

/**
 * Formats an exact USD decimal string. Intl formats the string itself, so no
 * binary floating point rounding is introduced before display.
 */
export function formatUsd(amount: string, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "USD",
    // Cents for larger amounts, four significant digits for sub-cent
    // per-token prices, whichever keeps more precision.
    maximumFractionDigits: 2,
    maximumSignificantDigits: 4,
    roundingPriority: "morePrecision",
  } as Intl.NumberFormatOptions).format(amount as unknown as number);
}

/**
 * Prompt 62 P1-14: a per-1,000-token USD decimal string as the same price
 * per 1M tokens, by moving the decimal point three places (exact; no float).
 */
export function perMillionTokens(per1k: string): string {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(per1k.trim());
  if (!match) return per1k;
  const whole = match[1] ?? "0";
  const fraction = (match[2] ?? "").padEnd(3, "0");
  const digits = `${whole}${fraction.slice(0, 3)}`.replace(/^0+(?=\d)/, "");
  const rest = fraction.slice(3).replace(/0+$/, "");
  return rest ? `${digits}.${rest}` : digits;
}

/**
 * A listed USD price per 1M tokens: cents from one cent up ($0.10, $2.50,
 * $15.00), two significant digits below a cent, so a tiny price never
 * reads as $0.00.
 */
export function formatUsdPerMillion(per1k: string, locale: string): string {
  const amount = perMillionTokens(per1k);
  const small = Number(amount) > 0 && Number(amount) < 0.01;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "USD",
    ...(small
      ? { maximumSignificantDigits: 2 }
      : { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  }).format(amount as unknown as number);
}

function tokens(count: number, locale: string): string {
  return new Intl.NumberFormat(locale).format(count);
}

/**
 * P2.9: listed input and output prices (per 1M tokens, P1-14) and a clearly
 * estimated session cost with the assumptions in view. Unknown stays unknown.
 * Provider charges are billed by the provider, separately from PrepKit plans.
 */
export function CostEstimate({
  option,
  locale,
}: {
  option: InterviewModelOption | undefined;
  locale: string;
}) {
  const t = useTranslations("prepkit.practice.cost");
  const a = INTERVIEW_COST_ASSUMPTIONS;
  const estimate = option ? estimateInterviewCost(option) : null;
  const retry = option ? estimateReportRetry(option) : null;
  const price = (amount: string | null | undefined) =>
    amount === null || amount === undefined
      ? t("unknown")
      : formatUsdPerMillion(amount, locale);
  return (
    <section
      aria-labelledby="practice-cost-title"
      className="space-y-2 rounded-pk-lg border border-pk-line p-4 text-sm"
      data-practice-cost
    >
      <h3 id="practice-cost-title" className="font-semibold">
        {t("title")}
      </h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt>{t("inputPrice")}</dt>
        <dd data-practice-cost-input>{price(option?.inputPricePer1k)}</dd>
        <dt>{t("outputPrice")}</dt>
        <dd data-practice-cost-output>{price(option?.outputPricePer1k)}</dd>
        <dt>{t("estimate")}</dt>
        <dd data-practice-cost-total>
          {estimate
            ? t("about", { amount: formatUsd(estimate.totalUsd, locale) })
            : t("unknown")}
        </dd>
      </dl>
      <p className="text-pk-ink-muted" data-practice-cost-assumptions>
        {t("assumptions", {
          answers: a.answers,
          inputTokens: tokens(
            a.answers * a.inputTokensPerAnswer + a.reportInputTokens,
            locale,
          ),
          outputTokens: tokens(
            a.answers * a.outputTokensPerAnswer + a.reportOutputTokens,
            locale,
          ),
        })}
      </p>
      <p className="text-pk-ink-muted" data-practice-cost-retry>
        {retry
          ? t("retryKnown", { amount: formatUsd(retry, locale) })
          : t("retryUnknown")}
      </p>
      <p className="text-pk-ink-muted">{t("separate")}</p>
    </section>
  );
}
