import { isBlurredRating, type CardRating } from "@/lib/cards/rating";
import { monogramUrl } from "@/lib/images/monogram-url";

/**
 * Adres obrazu karty: endpoint z kontrolą dostępu albo monogram z imienia (Faza 5.2). Monogram
 * nie jest rozmywany - to tylko inicjały.
 */
export function cardImageUrl(
  { imageKey, name }: { imageKey: string | null; name: string },
  { blur = false } = {},
): string {
  if (!imageKey) return monogramUrl(name);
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
