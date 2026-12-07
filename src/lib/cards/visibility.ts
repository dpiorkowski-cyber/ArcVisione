import type { Prisma } from "@/generated/prisma/client";
import type { CardKind } from "./kind";
import { ratingAllowed, type CardRating } from "./rating";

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
// Lorebooki (Faza 5.1): te same zasady, funkcje `*Lorebook*` niżej; galeria Open World tylko
// z kartami WORLD, których lorebook oglądający widzi.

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

/**
 * Karty w galerii publicznej: bez prywatnych, także własnych (te są w „Moje karty”).
 * Osobne galerie wg typu (D1a): główna = CHARACTER; Open World = WORLD z podpiętym lorebookiem,
 * który oglądający widzi i który ma co najmniej jeden włączony wpis (karta świata bez lorebooka
 * jest bezwartościowa).
 */
export function galleryCardsWhere(
  viewer: Viewer,
  kind: CardKind = "CHARACTER",
): Prisma.CardWhereInput {
  const base: Prisma.CardWhereInput = {
    status: "ACTIVE",
    visibility: "PUBLIC",
    rating: { in: allowedRatings(viewer) },
    kind,
  };
  if (kind === "CHARACTER") return base;
  return {
    ...base,
    lorebook: {
      is: { AND: [visibleLorebooksWhere(viewer), { entries: { some: { enabled: true } } }] },
    },
  };
}

// ---------------------------------------------------------------------------
// Lorebooki (docs/OPEN-WORLD.md, D2c). Te same zasady co karty: ACTIVE, PUBLIC w granicach
// kategorii oglądającego, PRIVATE tylko właściciel, admin wszystko. Lorebook zawsze ma konto
// właściciela (gość nie zapisuje lorebooków), więc gość widzi wyłącznie publiczne SAFE.
// ---------------------------------------------------------------------------

/** Warunek Prisma: lorebooki, które oglądający może zobaczyć (i pobrać). */
export function visibleLorebooksWhere(viewer: Viewer): Prisma.LorebookWhereInput {
  if (viewer.kind === "user" && viewer.role === "ADMIN") return { status: "ACTIVE" };
  const publicBooks: Prisma.LorebookWhereInput = {
    visibility: "PUBLIC",
    rating: { in: allowedRatings(viewer) },
  };
  if (viewer.kind !== "user") return { status: "ACTIVE", ...publicBooks };
  return { status: "ACTIVE", OR: [publicBooks, { ownerId: viewer.userId }] };
}

/** Publiczne lorebooki do przeglądania i kopiowania (bez własnych prywatnych). */
export function publicLorebooksWhere(viewer: Viewer): Prisma.LorebookWhereInput {
  return { status: "ACTIVE", visibility: "PUBLIC", rating: { in: allowedRatings(viewer) } };
}

export interface LorebookFacts {
  ownerId: string;
  status: string;
  visibility: string;
  rating: CardRating;
}

/** To samo co `visibleLorebooksWhere`, dla jednego rekordu już pobranego z bazy. */
export function lorebookVisibleTo(viewer: Viewer, book: LorebookFacts): boolean {
  if (book.status !== "ACTIVE") return false;
  if (viewer.kind === "user" && (viewer.role === "ADMIN" || book.ownerId === viewer.userId)) {
    return true;
  }
  return book.visibility === "PUBLIC" && allowedRatings(viewer).includes(book.rating);
}

/**
 * Edycja lorebooka i jego wpisów (także generatory i „Pobierz zmiany ze źródła”): właściciel albo
 * admin. Cudzy publiczny lorebook najpierw się kopiuje (D2b).
 */
export function canEditLorebook(viewer: Viewer, book: Pick<LorebookFacts, "ownerId" | "status">) {
  if (book.status !== "ACTIVE" || viewer.kind !== "user") return false;
  return viewer.role === "ADMIN" || book.ownerId === viewer.userId;
}

/** Kategorie, które właściciel może nadać lorebookowi (jak `cardSettingsPermissions`). */
export function lorebookRatingOptions(viewer: Viewer): CardRating[] {
  if (viewer.kind !== "user") return [];
  return viewer.role === "ADMIN" ? ["SAFE", "ADULT", "NSFW"] : allowedRatings(viewer);
}

/**
 * Niezmiennik D2c: kategoria karty >= kategoria jej lorebooka (karta SAFE nie wbuduje lorebooka
 * NSFW). Złamanie = 403 `rating_not_allowed` przy podpinaniu i zmianie kategorii, nigdy ciche
 * obniżenie.
 */
export function lorebookFitsCard(cardRating: CardRating, lorebookRating: CardRating): boolean {
  return ratingAllowed(lorebookRating, cardRating);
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
 * Kategoria: autor - tylko w granicach własnych uprawnień (bez NSFW nie oznaczy karty jako NSFW,
 * musi najpierw włączyć NSFW w ustawieniach); admin - każdą (także na karcie gościa).
 */
export function cardSettingsPermissions(
  viewer: Viewer,
  card: EditableCardFacts,
  now = new Date(),
): { visibility: boolean; rating: CardRating[] } {
  if (viewer.kind !== "user" || !canEditCard(viewer, card, now)) {
    return { visibility: false, rating: [] };
  }
  const rating: CardRating[] =
    viewer.role === "ADMIN" ? ["SAFE", "ADULT", "NSFW"] : allowedRatings(viewer);
  return { visibility: card.ownerId !== null, rating };
}
