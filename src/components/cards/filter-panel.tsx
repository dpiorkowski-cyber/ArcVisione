import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { filtersQuery, toggleRating, type CardFilters } from "@/lib/cards/filters";
import { artStyles, cardSizes, type CardRating } from "@/lib/cards/rating";
import { recipeLanguages } from "@/lib/recipes/languages";
import { cn } from "@/lib/utils";

// Lewy panel filtrów (galeria, „Moje karty”). Same linki (GET), bez JS: stan w adresie.
// „Odsłoń grafiki” działa tylko na bieżącej stronie - po przejściu dalej obrazy NSFW
// znowu są rozmyte. Nowe filtry: kolejna sekcja <FilterSection> poniżej.

type Pathname = "/" | "/me/cards" | "/open-world";

interface Props {
  pathname: Pathname;
  filters: CardFilters;
  /** Kategorie, które oglądający może zobaczyć (galeria) albo wszystkie (własne karty). */
  ratings: readonly CardRating[];
  /** Pozostałe parametry strony zachowywane przy zmianie filtra (np. q, tag). */
  baseQuery?: Record<string, string>;
  /** Czy na stronie są karty, które da się odsłonić (NSFW innych autorów). */
  canReveal: boolean;
}

const ratingTone: Record<CardRating, string> = {
  SAFE: "",
  ADULT: "text-orange-500",
  NSFW: "text-red-500",
};

export function FilterPanel({ pathname, filters, ratings, baseQuery = {}, canReveal }: Props) {
  const t = useTranslations("Filters");
  const c = useTranslations("Categories");
  // Zmiana filtra wraca na 1. stronę; odsłonięcie zostaje tylko przy przełączniku reveal.
  const href = (patch: Partial<CardFilters>) => ({
    pathname,
    query: { ...baseQuery, ...filtersQuery({ ...filters, reveal: false, ...patch }) },
  });
  const activeRatings = filters.ratings ?? ratings;
  const hasFilters =
    filters.ratings !== null ||
    filters.style !== null ||
    filters.size !== null ||
    filters.language !== null;

  return (
    <aside className="flex flex-col gap-4 text-sm md:sticky md:top-4" aria-label={t("title")}>
      {canReveal && (
        <Link
          href={href({ reveal: !filters.reveal })}
          scroll={false}
          className={cn(
            "rounded-lg border px-3 py-2 text-center font-medium transition-colors hover:bg-muted",
            filters.reveal ? "border-red-500/60 text-red-500" : "",
          )}
        >
          {filters.reveal ? t("blur") : t("reveal")}
        </Link>
      )}

      {ratings.length > 1 && (
        <FilterSection title={t("rating")}>
          {ratings.map((r) => (
            <Option
              key={r}
              href={href({ ratings: toggleRating(filters.ratings, r, ratings) })}
              active={activeRatings.includes(r)}
              checkbox
              className={ratingTone[r]}
            >
              {c(`ratings.${r}`)}
            </Option>
          ))}
        </FilterSection>
      )}

      {/* Kolejność sekcji (decyzja autora): kategoria, język, rozmiar, styl. */}
      <FilterSection title={t("language")}>
        <Option href={href({ language: null })} active={filters.language === null}>
          {t("all")}
        </Option>
        {recipeLanguages.map((l) => (
          <Option
            key={l.value}
            href={href({ language: l.value })}
            active={filters.language === l.value}
          >
            {l.label}
          </Option>
        ))}
        <Option href={href({ language: "NONE" })} active={filters.language === "NONE"}>
          {t("languageNone")}
        </Option>
      </FilterSection>

      <FilterSection title={t("size")}>
        <Option href={href({ size: null })} active={filters.size === null}>
          {t("all")}
        </Option>
        {cardSizes.map((s) => (
          <Option key={s} href={href({ size: s })} active={filters.size === s}>
            {c(`sizes.${s}`)}
          </Option>
        ))}
      </FilterSection>

      <FilterSection title={t("style")}>
        <Option href={href({ style: null })} active={filters.style === null}>
          {t("all")}
        </Option>
        {artStyles.map((s) => (
          <Option key={s} href={href({ style: s })} active={filters.style === s}>
            {c(`styles.${s}`)}
          </Option>
        ))}
        <Option href={href({ style: "NONE" })} active={filters.style === "NONE"}>
          {t("styleNone")}
        </Option>
      </FilterSection>

      {hasFilters && (
        <Link
          href={{ pathname, query: baseQuery }}
          className="text-xs text-muted-foreground underline"
        >
          {t("clear")}
        </Link>
      )}
    </aside>
  );
}

function FilterSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details open className="group rounded-lg border p-2">
      <summary className="cursor-pointer text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {title}
      </summary>
      <ul className="mt-2 flex flex-col gap-0.5">{children}</ul>
    </details>
  );
}

function Option({
  href,
  active,
  checkbox = false,
  className,
  children,
}: {
  href: { pathname: Pathname; query: Record<string, string> };
  active: boolean;
  checkbox?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <li>
      <Link
        href={href}
        scroll={false}
        aria-current={active ? "true" : undefined}
        className={cn(
          "flex items-center gap-2 rounded px-2 py-1 transition-colors hover:bg-muted",
          active && !checkbox && "bg-muted font-medium",
          className,
        )}
      >
        {checkbox && (
          <span
            aria-hidden
            className={cn(
              "flex size-3.5 items-center justify-center rounded-sm border text-[10px]",
              active && "border-primary bg-primary text-primary-foreground",
            )}
          >
            {active ? "✓" : ""}
          </span>
        )}
        {children}
      </Link>
    </li>
  );
}
