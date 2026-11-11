import { readGuestId } from "@/lib/guest";
import { apiError, rejectForeignOrigin } from "@/lib/http/responses";
import { loadSession, type LoadedSession, type Owner } from "./store";

/**
 * Wspólny początek endpointów sesji: weryfikacja Origin (dla zmian stanu),
 * identyfikacja gościa i kontrola właściciela. Zwraca sesję albo gotową odpowiedź błędu.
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
  const guestId = await readGuestId();
  if (!guestId) return { error: apiError("not_found", 404) };
  const owner = { guestId };
  const session = await loadSession(id, owner);
  if (!session) return { error: apiError("not_found", 404) };
  return { session, owner };
}
