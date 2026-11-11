/** Adres obrazu karty: endpoint z kontrolą dostępu albo obraz domyślny. */
export function cardImageUrl(imageKey: string | null): string {
  return imageKey ? `/api/images/${imageKey}` : "/default-avatar.png";
}
