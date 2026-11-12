import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { CardGrid } from "@/components/cards/card-grid";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { listMyCards } from "@/lib/cards/store";
import { getViewer } from "@/lib/viewer";

// "Moje karty": wszystkie aktywne karty zalogowanego (publiczne, prywatne, NSFW).
// Edycja, usuwanie i zmiana widoczności na stronie karty.
export default async function MyCardsPage({ params }: PageProps<"/[locale]/me/cards">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("MyCards");

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
          <p className="text-muted-foreground">{t("subtitle")}</p>
        </div>
        <Link href="/create" className={buttonVariants()}>
          {t("create")}
        </Link>
      </header>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-muted" />}>
        <MyCards />
      </Suspense>
    </section>
  );
}

async function MyCards() {
  const [viewer, t] = await Promise.all([getViewer(), getTranslations("MyCards")]);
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
  const items = await listMyCards(viewer);
  if (items.length === 0) return <p className="text-muted-foreground">{t("empty")}</p>;
  return <CardGrid items={items} />;
}
