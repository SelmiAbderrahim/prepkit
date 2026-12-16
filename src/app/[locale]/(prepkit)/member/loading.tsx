import { getTranslations } from "next-intl/server";

import { LoadingRegion } from "@/components/prepkit/skeleton";

export default async function MemberLoading() {
  const t = await getTranslations("prepkit.shell.boundary");
  return (
    <LoadingRegion
      label={t("loading")}
      className="min-h-[90rem] min-w-0 sm:min-h-[58rem]"
    />
  );
}
