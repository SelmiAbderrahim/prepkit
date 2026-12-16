"use client";
import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import type { PracticeProps } from "./practice";
import { PracticeSkeleton } from "./practice-skeleton";

const Practice = dynamic(
  () => import("./practice").then((module) => module.Practice),
  { ssr: false, loading: PracticeLoading },
);
function PracticeLoading() {
  const t = useTranslations("prepkit.practice");
  return <PracticeSkeleton label={t("loading")} />;
}
export function PracticeLoader(props: PracticeProps) {
  // P2.10: the skeleton reserves the real layout; no fixed min-height gap.
  return (
    <div className="min-w-0" data-practice-shell>
      <Practice {...props} />
    </div>
  );
}
