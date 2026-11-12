import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { CardGrid } from "@/components/cards/card-grid";
import { FilterPanel } from "@/components/cards/filter-panel";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { parseCardFilters } from "@/lib/cards/filters";
import { cardRatings } from "@/lib/cards/rating";
import { listMyCards } from "@/lib/cards/store";
import { getViewer } from "@/lib/viewer";

// "Moje karty": wszystkie aktywne karty zalogowanego (publiczne, prywatne, NSFW).
// Edycja, usuwanie i zmiana widoczności na stronie karty.
export default async function MyCardsPage({
  params,
  searchParams,
}: PageProps<"/[locale]/me/cards">) {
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
        <MyCards searchParams={searchParams} />
      </Suspense>
    </section>
  );
}

async function MyCards({ searchParams }: Pick<PageProps<"/[locale]/me/cards">, "searchParams">) {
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
  // Własne karty NSFW też są domyślnie rozmyte („Odsłoń grafiki” dla bieżącej strony);
  // w panelu wszystkie kategorie (autor widzi własne karty każdej kategorii).
  const filters = parseCardFilters(await searchParams);
  const items = await listMyCards(viewer, filters);
  const filtered =
    filters.ratings !== null ||
    filters.style !== null ||
    filters.size !== null ||
    filters.language !== null;
  return (
    <div className="grid gap-6 md:grid-cols-[13rem_minmax(0,1fr)]">
      <FilterPanel
        pathname="/me/cards"
        filters={filters}
        ratings={cardRatings}
        canReveal={items.some((item) => item.rating === "NSFW")}
      />
      {items.length > 0 ? (
        <CardGrid items={items} reveal={filters.reveal} />
      ) : (
        <p className="text-muted-foreground">{filtered ? t("emptyFiltered") : t("empty")}</p>
      )}
    </div>
  );
}
