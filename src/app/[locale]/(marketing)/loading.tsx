import { getTranslations } from "next-intl/server";

export default async function Loading() {
  const t = await getTranslations("ui");
  return (
    <div className="mx-auto flex min-h-screen max-w-3xl items-center justify-center px-4">
      <div
        role="status"
        aria-label={t("loading")}
        className="h-6 w-6 animate-spin rounded-full border-2 border-muted border-t-foreground motion-reduce:animate-none"
      />
    </div>
  );
}
