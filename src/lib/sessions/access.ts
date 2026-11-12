import { ensureGuestId, readGuestId } from "@/lib/guest";
import { apiError, rejectForeignOrigin } from "@/lib/http/responses";
import { getCurrentUser } from "@/lib/viewer";
import { loadSession, type LoadedSession, type Owner } from "./store";

/** Właściciel bieżącego żądania: zalogowany użytkownik albo gość z cookie (albo nikt). */
export async function currentOwner(): Promise<Owner | null> {
  const user = await getCurrentUser();
  if (user)
    return {
      kind: "user",
      userId: user.id,
      adultAllowed: user.showAdult,
      nsfwAllowed: user.showNsfw,
    };
  const guestId = await readGuestId();
  return guestId ? { kind: "guest", guestId } : null;
}

/** Jak currentOwner, ale tworzy cookie gościa, gdy go brak (tylko route handlery / akcje). */
export async function ensureOwner(): Promise<Owner> {
  return (await currentOwner()) ?? { kind: "guest", guestId: await ensureGuestId() };
}

/** Klucz limitów (RateLimitEvent.subject) dla właściciela. */
export function ownerSubject(owner: Owner): string {
  return owner.kind === "user" ? `user:${owner.userId}` : `guest:${owner.guestId}`;
}

/**
 * Wspólny początek endpointów sesji: weryfikacja Origin (dla zmian stanu),
 * identyfikacja właściciela i kontrola dostępu. Zwraca sesję albo gotową odpowiedź błędu.
 */
export async function sessionFromRequest(
  request: Request,
  id: string,
  { checkOrigin = true }: { checkOrigin?: boolean } = {},
): Promise<{ session: LoadedSession; owner: Owner } | { error: Response }> {
  if (checkOrigin) {
    const forbidden = rejectForeignOrigin(request);
    if (forbidden) return { error: forbidden };
  }
  const owner = await currentOwner();
  if (!owner) return { error: apiError("not_found", 404) };
  const session = await loadSession(id, owner);
  if (!session) return { error: apiError("not_found", 404) };
  return { session, owner };
}
