import { isBlurredRating, type CardRating } from "@/lib/cards/rating";

/** Adres obrazu karty: endpoint z kontrolą dostępu albo obraz domyślny. */
export function cardImageUrl(imageKey: string | null, { blur = false } = {}): string {
  if (!imageKey) return "/default-avatar.png";
  return blur ? `/api/images/${imageKey}?variant=blur` : `/api/images/${imageKey}`;
}

/**
 * Karta NSFW oglądana przez kogoś innego niż autor: domyślnie rozmyta (ARCHITECTURE.md 5.8).
 * Karty +18 nie są rozmywane (Faza 4.1).
 */
export function isBlurred(card: { rating: CardRating; isAuthor: boolean }): boolean {
  return isBlurredRating(card.rating) && !card.isAuthor;
}
