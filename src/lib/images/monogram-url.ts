// Adres monogramu karty bez obrazu (bez sharp - importowane też w komponentach klienckich).

/** Maks. długość nazwy przyjmowanej do wyliczenia monogramu (trasa i eksport). */
export const MONOGRAM_NAME_MAX = 200;

export function monogramUrl(name: string): string {
  return `/api/monogram?name=${encodeURIComponent(name.trim().slice(0, MONOGRAM_NAME_MAX))}`;
}
