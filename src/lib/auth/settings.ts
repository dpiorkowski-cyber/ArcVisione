import { z } from "zod";
import { db } from "@/lib/db";
import { localeSchema } from "./account";

// Ustawienia konta (ARCHITECTURE.md 5.6): język UI i "pokaż treści 18+".
// Włączenie 18+ wymaga jawnego potwierdzenia pełnoletności (zapisywany czas).

export const settingsUpdateSchema = z
  .object({
    locale: localeSchema.optional(),
    showNsfw: z.boolean().optional(),
    confirmAdult: z.literal(true).optional(),
  })
  .strict();
export type SettingsUpdate = z.infer<typeof settingsUpdateSchema>;

export type SettingsResult =
  | { ok: true; locale: string; showNsfw: boolean }
  | { ok: false; error: "adult_confirmation_required" | "not_found" };

export async function updateSettings(
  userId: string,
  update: SettingsUpdate,
  now = new Date(),
): Promise<SettingsResult> {
  if (update.showNsfw === true && update.confirmAdult !== true) {
    return { ok: false, error: "adult_confirmation_required" };
  }
  const exists = await db.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!exists) return { ok: false, error: "not_found" };

  const user = await db.user.update({
    where: { id: userId },
    data: {
      ...(update.locale ? { locale: update.locale } : {}),
      ...(update.showNsfw === true ? { showNsfw: true, nsfwConfirmedAt: now } : {}),
      ...(update.showNsfw === false ? { showNsfw: false } : {}),
    },
    select: { locale: true, showNsfw: true },
  });
  return { ok: true, ...user };
}
