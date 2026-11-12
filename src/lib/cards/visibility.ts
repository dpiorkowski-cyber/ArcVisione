import type { Prisma } from "@/generated/prisma/client";
import type { CardRating } from "./rating";

// JEDYNE miejsce reguł widoczności kart. Używane w galerii, na stronie karty,
// w eksporcie, przy obrazach i w First Message Builderze.
// Ukrycie w UI to nie zabezpieczenie: każde zapytanie o karty idzie przez te funkcje.
//
// Reguły (ARCHITECTURE.md 5.8, 7.3; Faza 4.1 - kategorie):
// - tylko karty ACTIVE,
// - PUBLIC widzą wszyscy uprawnieni; PRIVATE tylko autor (i admin),
// - SAFE: wszyscy; ADULT (+18): zalogowany z włączonym +18;
//   NSFW: zalogowany z włączonym +18 i NSFW (rozmyte w UI),
// - gość widzi wyłącznie SAFE,
// - autor zawsze widzi własne karty (każdej kategorii i prywatne),
// - admin widzi wszystko.

export type Viewer =
  | { kind: "guest"; guestId: string | null }
  | {
      kind: "user";
      userId: string;
      role: "USER" | "ADMIN";
      showAdult: boolean;
      showNsfw: boolean;
    };

/** +18 w listach: tylko zalogowany z włączonym +18 (także admin musi je włączyć). */
export function canSeeAdult(viewer: Viewer): boolean {
  return viewer.kind === "user" && viewer.showAdult;
}

/** NSFW w listach: zalogowany z włączonym +18 i NSFW. */
export function canSeeNsfw(viewer: Viewer): boolean {
  return viewer.kind === "user" && viewer.showAdult && viewer.showNsfw;
}

/** Kategorie, które oglądający może zobaczyć w cudzych kartach. */
export function allowedRatings(viewer: Viewer): CardRating[] {
  const ratings: CardRating[] = ["SAFE"];
  if (canSeeAdult(viewer)) ratings.push("ADULT");
  if (canSeeNsfw(viewer)) ratings.push("NSFW");
  return ratings;
}

/** Warunek „to karta tego oglądającego” albo null, gdy nie da się go określić. */
function ownedBy(viewer: Viewer): Prisma.CardWhereInput | null {
  if (viewer.kind === "user") return { ownerId: viewer.userId };
  return viewer.guestId ? { guestId: viewer.guestId } : null;
}

/** Warunek Prisma: karty, które oglądający może zobaczyć. */
export function visibleCardsWhere(viewer: Viewer): Prisma.CardWhereInput {
  if (viewer.kind === "user" && viewer.role === "ADMIN") return { status: "ACTIVE" };

  const publicCards: Prisma.CardWhereInput = {
    visibility: "PUBLIC",
    rating: { in: allowedRatings(viewer) },
  };
  const own = ownedBy(viewer);
  return { status: "ACTIVE", OR: own ? [publicCards, own] : [publicCards] };
}

/** Karty w galerii publicznej: bez prywatnych, także własnych (te są w „Moje karty”). */
export function galleryCardsWhere(viewer: Viewer): Prisma.CardWhereInput {
  return {
    status: "ACTIVE",
    visibility: "PUBLIC",
    rating: { in: allowedRatings(viewer) },
  };
}

export interface EditableCardFacts {
  ownerId: string | null;
  guestId: string | null;
  guestEditUntil: Date | null;
  status: string;
}

/**
 * Czy oglądający może edytować/usunąć kartę.
 * Gość: ta sama przeglądarka (guest_id) i przed upływem guestEditUntil.
 */
export function canEditCard(viewer: Viewer, card: EditableCardFacts, now = new Date()): boolean {
  if (card.status !== "ACTIVE") return false;
  if (viewer.kind === "user") {
    return viewer.role === "ADMIN" || (card.ownerId !== null && card.ownerId === viewer.userId);
  }
  return (
    viewer.guestId !== null &&
    card.guestId === viewer.guestId &&
    card.ownerId === null &&
    card.guestEditUntil !== null &&
    now < card.guestEditUntil
  );
}

/** Czy oglądający jest autorem karty (bez względu na limit czasu edycji). */
export function isAuthor(viewer: Viewer, card: Pick<EditableCardFacts, "ownerId" | "guestId">) {
  if (viewer.kind === "user") return card.ownerId === viewer.userId;
  return viewer.guestId !== null && card.guestId === viewer.guestId;
}

/**
 * Zmiana ustawień karty (poza treścią). Widoczność: tylko karta przypisana do konta
 * (karta gościa zostaje PUBLIC - nikt poza autorem-gościem nie widziałby prywatnej).
 * Kategoria: autor może ją zmienić, admin może ją wymusić (także na karcie gościa).
 * Zaostrzenie kategorii zawsze jest bezpieczne, więc autor ma do wyboru wszystkie trzy.
 */
export function cardSettingsPermissions(
  viewer: Viewer,
  card: EditableCardFacts,
  now = new Date(),
): { visibility: boolean; rating: boolean } {
  if (viewer.kind !== "user" || !canEditCard(viewer, card, now)) {
    return { visibility: false, rating: false };
  }
  return { visibility: card.ownerId !== null, rating: true };
}
