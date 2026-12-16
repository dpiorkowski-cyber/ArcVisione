import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { ProviderManager } from "@/components/account/provider-form";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { listConnections } from "@/lib/providers/store";
import { getCurrentUser } from "@/lib/viewer";

export default async function ProvidersPage({ params }: PageProps<"/[locale]/settings/providers">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("Providers");

  return (
    <section className="mx-auto flex w-full max-w-xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <Link href="/settings" className="text-sm text-muted-foreground underline">
          {t("back")}
        </Link>
        <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
      </header>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-muted" />}>
        <Providers />
      </Suspense>
    </section>
  );
}

async function Providers() {
  const [user, t] = await Promise.all([getCurrentUser(), getTranslations("Settings")]);
  if (!user) {
    return (
      <p className="text-muted-foreground">
        {t("loginRequired")}{" "}
        <Link href="/login" className="underline">
          {t("loginLink")}
        </Link>
      </p>
    );
  }
  return (
    <ProviderManager initial={await listConnections(user.id)} isAdmin={user.role === "ADMIN"} />
  );
}
