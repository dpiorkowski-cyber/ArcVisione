import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { Gallery } from "@/components/cards/gallery";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";

// Strona startowa = galeria publicznych kart postaci (z regułami z visibility.ts).
// Karty świata mają osobną galerię w zakładce Open World RPG (D1a).
export default async function HomePage({ params, searchParams }: PageProps<"/[locale]">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("HomePage");

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="font-heading text-3xl font-semibold tracking-tight">{t("title")}</h1>
          <p className="text-muted-foreground">{t("tagline")}</p>
        </div>
        <Link href="/create" className={buttonVariants()}>
          {t("cta")}
        </Link>
      </header>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-muted" />}>
        <Gallery searchParams={searchParams} pathname="/" kind="CHARACTER" />
      </Suspense>
    </section>
  );
}
