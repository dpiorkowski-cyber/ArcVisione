import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { PersonaList } from "@/components/personas/persona-list";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { listMyPersonas } from "@/lib/personas/store";
import { getViewer } from "@/lib/viewer";

// „Moje persony”: persony zalogowanego (z kreatora persony i z propozycji przy kartach).
// Edycja i usuwanie przez /api/personas/[id]; link do karty tylko, gdy jest widoczna.
export default async function MyPersonasPage({ params }: PageProps<"/[locale]/me/personas">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("MyPersonas");

  return (
    <section className="flex max-w-3xl flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
          <p className="text-muted-foreground">{t("subtitle")}</p>
        </div>
        <Link href="/create/persona" className={buttonVariants()}>
          {t("create")}
        </Link>
      </header>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-muted" />}>
        <MyPersonas />
      </Suspense>
    </section>
  );
}

async function MyPersonas() {
  const [viewer, t] = await Promise.all([getViewer(), getTranslations("MyPersonas")]);
  if (viewer.kind !== "user") {
    return (
      <p className="text-muted-foreground">
        {t("loginRequired")}{" "}
        <Link href="/login" className="underline">
          {t("loginLink")}
        </Link>
      </p>
    );
  }
  return <PersonaList initial={await listMyPersonas(viewer)} />;
}
