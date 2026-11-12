import { isBlurredRating, type CardRating } from "@/lib/cards/rating";

/** Adres obrazu karty: endpoint z kontrolą dostępu albo obraz domyślny. */
export function cardImageUrl(imageKey: string | null, { blur = false } = {}): string {
  if (!imageKey) return "/default-avatar.png";
  return blur ? `/api/images/${imageKey}?variant=blur` : `/api/images/${imageKey}`;
}

/**
 * Karta NSFW: domyślnie rozmyta dla KAŻDEGO, także dla autora (decyzja autora, Faza 4.1),
 * dopóki oglądający nie kliknie „Odsłoń grafiki” / „Odsłoń kartę” (?reveal=1).
 * Karty +18 i Safe nie są rozmywane.
 */
export function isBlurred(card: { rating: CardRating }): boolean {
  return isBlurredRating(card.rating);
}
