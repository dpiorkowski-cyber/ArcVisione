import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ModelSettingsForm } from "@/components/admin/model-settings-form";
import type { Locale } from "@/i18n/routing";
import { getCurrentUser } from "@/lib/viewer";

export default async function AdminModelPage({ params }: PageProps<"/[locale]/admin/model">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("AdminModel");

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </header>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-muted" />}>
        <AdminOnly>
          <ModelSettingsForm />
        </AdminOnly>
      </Suspense>
    </section>
  );
}

async function AdminOnly({ children }: { children: React.ReactNode }) {
  const me = await getCurrentUser();
  // Ukrycie w UI to nie zabezpieczenie: endpointy /api/admin/* też sprawdzają rolę.
  if (!me || me.role !== "ADMIN") notFound();
  return children;
}
