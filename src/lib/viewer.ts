import { readGuestId } from "@/lib/guest";
import type { Viewer } from "@/lib/cards/visibility";

/**
 * Kto ogląda stronę / woła API. Faza 3: wyłącznie gość (z cookie guest_id albo bez).
 * Faza 4 doda zalogowanych użytkowników (rola, ustawienie 18+).
 */
export async function getViewer(): Promise<Viewer> {
  return { kind: "guest", guestId: await readGuestId() };
}
