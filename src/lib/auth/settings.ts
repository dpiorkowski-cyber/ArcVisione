import { z } from "zod";
import { db } from "@/lib/db";
import { localeSchema } from "./account";

// Ustawienia konta (ARCHITECTURE.md 5.6, Faza 4.1): język UI, „+18” i osobno „NSFW”.
// Włączenie +18 wymaga jawnego potwierdzenia pełnoletności (zapisywany czas).
// NSFW działa tylko przy włączonym +18; wyłączenie +18 wyłącza też NSFW.

export const settingsUpdateSchema = z
  .object({
    locale: localeSchema.optional(),
    showAdult: z.boolean().optional(),
    showNsfw: z.boolean().optional(),
    confirmAdult: z.literal(true).optional(),
  })
  .strict();
export type SettingsUpdate = z.infer<typeof settingsUpdateSchema>;

export type SettingsResult =
  | { ok: true; locale: string; showAdult: boolean; showNsfw: boolean }
  | { ok: false; error: "adult_confirmation_required" | "adult_required" | "not_found" };

export async function updateSettings(
  userId: string,
  update: SettingsUpdate,
  now = new Date(),
): Promise<SettingsResult> {
  const current = await db.user.findUnique({
    where: { id: userId },
    select: { showAdult: true },
  });
  if (!current) return { ok: false, error: "not_found" };

  // Potwierdzenie wieku tylko przy WŁĄCZANIU +18. Formularz wysyła stan obu przełączników
  // przy każdym zapisie, więc `showAdult: true` przy już włączonym +18 nie jest zmianą
  // (i nie nadpisuje daty potwierdzenia).
  const enablingAdult = update.showAdult === true && !current.showAdult;
  if (enablingAdult && update.confirmAdult !== true) {
    return { ok: false, error: "adult_confirmation_required" };
  }

  const adult = update.showAdult ?? current.showAdult;
  if (update.showNsfw === true && !adult) return { ok: false, error: "adult_required" };

  const user = await db.user.update({
    where: { id: userId },
    data: {
      ...(update.locale ? { locale: update.locale } : {}),
      ...(enablingAdult ? { showAdult: true, adultConfirmedAt: now } : {}),
      ...(update.showAdult === false ? { showAdult: false, showNsfw: false } : {}),
      ...(update.showNsfw !== undefined && adult ? { showNsfw: update.showNsfw } : {}),
    },
    select: { locale: true, showAdult: true, showNsfw: true },
  });
  return { ok: true, ...user };
}
