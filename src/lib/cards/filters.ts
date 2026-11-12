import type { Prisma } from "@/generated/prisma/client";
import {
  artStyleSchema,
  cardRatingSchema,
  cardRatings,
  cardSizeSchema,
  type ArtStyle,
  type CardRating,
  type CardSize,
} from "./rating";
import { recipeLanguageSchema, type RecipeLanguage } from "@/lib/recipes/languages";

// Filtry panelu w galerii i „Moich kartach” (Faza 4.1). Parametry z adresu (?rating=, ?style=,
// ?size=, ?lang=, ?reveal=1). Warunek z `filtersWhere` jest zawsze łączony przez AND z regułami
// z visibility.ts, więc filtr może wyniki tylko zawęzić, nigdy poszerzyć.

export interface CardFilters {
  /** Wybrane kategorie; null = wszystkie dozwolone. */
  ratings: CardRating[] | null;
  /** Styl grafiki; "NONE" = karty bez ustawionego stylu. */
  style: ArtStyle | "NONE" | null;
  size: CardSize | null;
  /** Język karty; "NONE" = karty bez ustawionego języka. */
  language: RecipeLanguage | "NONE" | null;
  /** Odsłonięte grafiki NSFW na tej stronie (domyślnie zawsze rozmyte). */
  reveal: boolean;
}

export type SearchParamsRecord = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return (Array.isArray(value) ? value[0] : value) || undefined;
}

export function parseCardFilters(sp: SearchParamsRecord): CardFilters {
  const rawRatings = first(sp.rating);
  const ratings = rawRatings
    ? cardRatings.filter((r) =>
        rawRatings
          .split(",")
          .map((s) => cardRatingSchema.safeParse(s.trim().toUpperCase()).data)
          .includes(r),
      )
    : [];
  const rawStyle = first(sp.style)?.toUpperCase();
  const rawLang = first(sp.lang);
  return {
    ratings: ratings.length > 0 ? ratings : null,
    style: rawStyle === "NONE" ? "NONE" : (artStyleSchema.safeParse(rawStyle).data ?? null),
    size: cardSizeSchema.safeParse(first(sp.size)?.toUpperCase()).data ?? null,
    language:
      rawLang?.toUpperCase() === "NONE"
        ? "NONE"
        : (recipeLanguageSchema.safeParse(rawLang).data ?? null),
    reveal: first(sp.reveal) === "1",
  };
}

/** Warunek Prisma z filtrów (do połączenia przez AND z warunkiem widoczności). */
export function filtersWhere(filters: CardFilters): Prisma.CardWhereInput[] {
  const where: Prisma.CardWhereInput[] = [];
  if (filters.ratings) where.push({ rating: { in: filters.ratings } });
  if (filters.style) where.push({ artStyle: filters.style === "NONE" ? null : filters.style });
  if (filters.size) where.push({ cardSize: filters.size });
  if (filters.language) {
    where.push({ language: filters.language === "NONE" ? null : filters.language });
  }
  return where;
}

/** Parametry adresu dla filtrów (bez pustych). */
export function filtersQuery(filters: CardFilters): Record<string, string> {
  return {
    ...(filters.ratings ? { rating: filters.ratings.join(",") } : {}),
    ...(filters.style ? { style: filters.style } : {}),
    ...(filters.size ? { size: filters.size } : {}),
    ...(filters.language ? { lang: filters.language } : {}),
    ...(filters.reveal ? { reveal: "1" } : {}),
  };
}

/**
 * Przełączenie jednej kategorii. `available` = kategorie pokazane w panelu.
 * Brak wybranych albo wszystkie wybrane = brak filtra (null).
 */
export function toggleRating(
  current: CardRating[] | null,
  rating: CardRating,
  available: readonly CardRating[],
): CardRating[] | null {
  const selected = current ?? [...available];
  const next = selected.includes(rating)
    ? selected.filter((r) => r !== rating)
    : cardRatings.filter((r) => r === rating || selected.includes(r));
  const inPanel = next.filter((r) => available.includes(r));
  return inPanel.length === 0 || inPanel.length === available.length ? null : inPanel;
}
