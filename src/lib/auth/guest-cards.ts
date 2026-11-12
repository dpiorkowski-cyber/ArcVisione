import type { Prisma } from "@/generated/prisma/client";
import { GUEST_COOKIE, verifyGuestCookie } from "@/lib/guest";

// Przepięcie kart gościa na konto (ARCHITECTURE.md 5.6, 7.4): przy rejestracji zapamiętujemy
// guest_id przeglądarki (z podpisanego cookie), a po akceptacji konta jego karty i sesje
// kreatora przechodzą na użytkownika. guest_id karty jest czyszczony, żeby ta przeglądarka
// po wylogowaniu nie widziała już kart, które autor np. ustawi jako prywatne.

/** guest_id z nagłówka Cookie (tylko z poprawnym podpisem). */
export function guestIdFromCookieHeader(cookie: string | null, secret: string): string | null {
  if (!cookie) return null;
  for (const part of cookie.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== GUEST_COOKIE) continue;
    let value = part.slice(eq + 1).trim();
    try {
      value = decodeURIComponent(value);
    } catch {
      return null;
    }
    return verifyGuestCookie(value, secret);
  }
  return null;
}

type Tx = Prisma.TransactionClient;

/** Przepina karty i sesje z `pendingGuestId` na konto. Zwraca liczbę przepiętych kart. */
export async function attachGuestCards(tx: Tx, userId: string): Promise<number> {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { pendingGuestId: true, status: true },
  });
  const guestId = user?.pendingGuestId;
  if (!guestId || user.status !== "ACTIVE") return 0;

  const cards = await tx.card.updateMany({
    where: { guestId, ownerId: null },
    data: { ownerId: userId, guestId: null, guestEditUntil: null },
  });
  await tx.creatorSession.updateMany({
    where: { guestId, userId: null },
    data: { userId, guestId: null },
  });
  await tx.user.update({ where: { id: userId }, data: { pendingGuestId: null } });
  return cards.count;
}
