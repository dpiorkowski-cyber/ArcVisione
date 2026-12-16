import { z } from "zod";
import { db } from "@/lib/db";

// Limity oparte na tabeli RateLimitEvent (okno przesuwne).

export const rateLimitActionSchema = z.enum([
  "session_start",
  "message",
  "message_undo",
  "comment",
  "card_save",
  "card_fork",
]);
export type RateLimitAction = z.infer<typeof rateLimitActionSchema>;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Sprawdza limit i, jeśli nie jest przekroczony, od razu zapisuje zdarzenie.
 * Zwraca false, gdy limit został osiągnięty.
 */
export async function consumeRateLimit(
  subject: string,
  action: RateLimitAction,
  limit: number,
  windowMs = DAY_MS,
): Promise<boolean> {
  const since = new Date(Date.now() - windowMs);
  const used = await db.rateLimitEvent.count({
    where: { subject, action, createdAt: { gte: since } },
  });
  if (used >= limit) return false;
  await db.rateLimitEvent.create({ data: { subject, action } });
  return true;
}
