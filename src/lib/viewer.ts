import { headers } from "next/headers";
import { cache } from "react";
import { accountStatusSchema, localeSchema, roleSchema } from "@/lib/auth/account";
import { authFor } from "@/lib/auth/server";
import type { Viewer } from "@/lib/cards/visibility";
import { readGuestId } from "@/lib/guest";

/** Zalogowany użytkownik z aktywnym kontem (dane do UI i autoryzacji). */
export interface CurrentUser {
  id: string;
  username: string;
  email: string;
  role: "USER" | "ADMIN";
  showAdult: boolean;
  /** NSFW działa tylko razem z +18. */
  showNsfw: boolean;
  locale: "pl" | "en";
}

/**
 * Użytkownik z sesji Better Auth albo null. Konto inne niż ACTIVE (zablokowane,
 * odrzucone po zalogowaniu) traktujemy jak gościa, nawet jeśli sesja jeszcze istnieje.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const h = await headers();
  const result = await authFor(h).api.getSession({ headers: h });
  if (!result) return null;
  const u = result.user;
  if (accountStatusSchema.safeParse(u.status).data !== "ACTIVE") return null;
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    role: roleSchema.catch("USER").parse(u.role),
    showAdult: u.showAdult === true,
    showNsfw: u.showAdult === true && u.showNsfw === true,
    locale: localeSchema.catch("pl").parse(u.locale),
  };
});

/** Kto ogląda stronę / woła API: zalogowany użytkownik albo gość (cookie guest_id). */
export async function getViewer(): Promise<Viewer> {
  const user = await getCurrentUser();
  if (user) {
    const { id: userId, role, showAdult, showNsfw } = user;
    return { kind: "user", userId, role, showAdult, showNsfw };
  }
  return { kind: "guest", guestId: await readGuestId() };
}
