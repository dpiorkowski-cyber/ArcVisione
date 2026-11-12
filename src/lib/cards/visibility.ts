import type { Prisma } from "@/generated/prisma/client";

// JEDYNE miejsce reguł widoczności kart. Używane w galerii, na stronie karty,
// w eksporcie, przy obrazach i (od Fazy 4) w First Message Builderze.
// Ukrycie w UI to nie zabezpieczenie: każde zapytanie o karty idzie przez te funkcje.
//
// Reguły (ARCHITECTURE.md 5.8, 7.3):
// - tylko karty ACTIVE,
// - PUBLIC widzą wszyscy uprawnieni; PRIVATE tylko autor (i admin),
// - NSFW: gość i zalogowany bez 18+ nigdy; zalogowany z 18+ tak (rozmyte w UI),
// - autor zawsze widzi własne karty (także NSFW i prywatne),
// - admin widzi wszystko.

export type Viewer =
  | { kind: "guest"; guestId: string | null }
  | { kind: "user"; userId: string; role: "USER" | "ADMIN"; showNsfw: boolean };

/** NSFW w listach: tylko zalogowany z włączonym 18+ (także admin musi je włączyć). */
export function canSeeNsfw(viewer: Viewer): boolean {
  return viewer.kind === "user" && viewer.showNsfw;
}

/** Warunek „to karta tego oglądającego” albo null, gdy nie da się go określić. */
function ownedBy(viewer: Viewer): Prisma.CardWhereInput | null {
  if (viewer.kind === "user") return { ownerId: viewer.userId };
  return viewer.guestId ? { guestId: viewer.guestId } : null;
}

/** Warunek Prisma: karty, które oglądający może zobaczyć. */
export function visibleCardsWhere(viewer: Viewer): Prisma.CardWhereInput {
  if (viewer.kind === "user" && viewer.role === "ADMIN") return { status: "ACTIVE" };

  const publicCards: Prisma.CardWhereInput = canSeeNsfw(viewer)
    ? { visibility: "PUBLIC" }
    : { visibility: "PUBLIC", nsfw: false };
  const own = ownedBy(viewer);
  return { status: "ACTIVE", OR: own ? [publicCards, own] : [publicCards] };
}

/** Karty w galerii publicznej: bez prywatnych, także własnych (te są w „Moje karty”). */
export function galleryCardsWhere(viewer: Viewer): Prisma.CardWhereInput {
  return {
    status: "ACTIVE",
    visibility: "PUBLIC",
    ...(canSeeNsfw(viewer) ? {} : { nsfw: false }),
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
 * Flaga NSFW: autor może ją zmienić, admin może ją wymusić (także na karcie gościa).
 */
export function cardSettingsPermissions(
  viewer: Viewer,
  card: EditableCardFacts,
  now = new Date(),
): { visibility: boolean; nsfw: boolean } {
  if (viewer.kind !== "user" || !canEditCard(viewer, card, now)) {
    return { visibility: false, nsfw: false };
  }
  return { visibility: card.ownerId !== null, nsfw: true };
}
