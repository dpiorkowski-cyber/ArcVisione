import { z } from "zod";

// Typ karty (Open World RPG, docs/OPEN-WORLD.md). Bez importów serwerowych: używane także w UI.

/** CHARACTER = zwykła karta postaci; WORLD = karta świata (narrator) z lorebookiem. */
export const cardKinds = ["CHARACTER", "WORLD"] as const;
export const cardKindSchema = z.enum(cardKinds);
export type CardKind = z.infer<typeof cardKindSchema>;

/** Nieznana wartość = CHARACTER. */
export function parseCardKind(value: string | null | undefined): CardKind {
  const parsed = cardKindSchema.safeParse(value);
  return parsed.success ? parsed.data : "CHARACTER";
}
