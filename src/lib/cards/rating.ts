import { z } from "zod";

// Kategorie kart (Faza 4.1). Bez importów serwerowych: używane także w UI.

/** Ocena treści: SAFE (bez rozmycia), ADULT = „+18” (bez rozmycia), NSFW (rozmyte). */
export const cardRatings = ["SAFE", "ADULT", "NSFW"] as const;
export const cardRatingSchema = z.enum(cardRatings);
export type CardRating = z.infer<typeof cardRatingSchema>;

/** Styl grafiki karty (tylko w ArcVisione, poza eksportem do SillyTavern). */
export const artStyles = [
  "REALISTIC",
  "SEMI_REALISTIC",
  "ANIME",
  "CARTOON",
  "RENDER_3D",
  "PAINTERLY",
  "PIXEL_ART",
  "OTHER",
] as const;
export const artStyleSchema = z.enum(artStyles);
export type ArtStyle = z.infer<typeof artStyleSchema>;

/** Rozmiar karty: BIG (pełne kreatory) albo SMALL (format tagów / odchudzona kopia). */
export const cardSizes = ["BIG", "SMALL"] as const;
export const cardSizeSchema = z.enum(cardSizes);
export type CardSize = z.infer<typeof cardSizeSchema>;

/**
 * Parametr `nsfw` recipe dla kategorii: SAFE -> off, ADULT -> limited (+18 bez dosłownych
 * opisów, akceptowane przez publiczne modele), NSFW -> on (tylko model lokalny).
 */
export const intimacyLevels = ["off", "limited", "on"] as const;
export const intimacyLevelSchema = z.enum(intimacyLevels);
export type IntimacyLevel = z.infer<typeof intimacyLevelSchema>;

const levelOf: Record<CardRating, IntimacyLevel> = { SAFE: "off", ADULT: "limited", NSFW: "on" };
const ratingOf: Record<IntimacyLevel, CardRating> = { off: "SAFE", limited: "ADULT", on: "NSFW" };

export function intimacyForRating(rating: CardRating): IntimacyLevel {
  return levelOf[rating];
}

/** Nieznana wartość = SAFE (off). */
export function ratingForIntimacy(level: string | undefined): CardRating {
  const parsed = intimacyLevelSchema.safeParse(level);
  return parsed.success ? ratingOf[parsed.data] : "SAFE";
}

/**
 * Czy kategoria mieści się w uprawnieniach (`max` = najostrzejsza dozwolona). Kategorii ponad
 * uprawnienia serwer NIE obniża po cichu, tylko odrzuca zapis (`rating_not_allowed`): treść NSFW
 * zapisana jako +18 / Safe to złamanie zasad (usunięcie karty, ostrzeżenie albo ban).
 */
export function ratingAllowed(rating: CardRating, max: CardRating): boolean {
  return cardRatings.indexOf(rating) <= cardRatings.indexOf(max);
}

/** Łagodniejsza z dwóch kategorii (przycięcie do uprawnień). */
export function minRating(a: CardRating, b: CardRating): CardRating {
  return cardRatings.indexOf(a) <= cardRatings.indexOf(b) ? a : b;
}

/** Ostrzejsza z dwóch kategorii (np. fork dziedziczy kategorię źródła). */
export function maxRating(a: CardRating, b: CardRating): CardRating {
  return cardRatings.indexOf(a) >= cardRatings.indexOf(b) ? a : b;
}

/** Rozmywane są wyłącznie karty NSFW (+18 nie). */
export function isBlurredRating(rating: CardRating): boolean {
  return rating === "NSFW";
}
