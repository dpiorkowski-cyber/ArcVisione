import type { CreatorMode } from "@/lib/recipes/schema";
import type { CardRating } from "@/lib/cards/rating";
import { z } from "zod";
import type { CardDraft } from "@/lib/cards/schema";

// Typy współdzielone przez serwer i klienta (bez importów serwerowych).

export const storedMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  createdAt: z.string(),
  /** Odpowiedź modelu przerwana przyciskiem Stop (fragment). */
  interrupted: z.boolean().optional(),
});
export type StoredMessage = z.infer<typeof storedMessageSchema>;
export const storedMessagesSchema = z.array(storedMessageSchema);

export const sessionStatusSchema = z.enum(["ACTIVE", "FINISHED", "ABANDONED"]);
export type SessionStatus = z.infer<typeof sessionStatusSchema>;

export interface ContextUsageView {
  used: number;
  limit: number;
  warn: boolean;
}

/** Dane sesji przekazywane do UI. Bez promptu systemowego. */
export interface SessionView {
  id: string;
  mode: CreatorMode;
  recipeTitle: string;
  activities: string[];
  messages: StoredMessage[];
  draft: CardDraft;
  recipeKey: string;
  /** Kategoria sesji: karta zapisze się z tą kategorią (Safe / +18 / NSFW). */
  rating: CardRating;
  /**
   * Kategoria wybrana na starcie. Wyższa niż `rating` = uprawnienia wyłączone w trakcie sesji:
   * karta zapisze się w niższej kategorii, UI ostrzega, że trzeba ją pod to zweryfikować.
   */
  requestedRating: CardRating;
  /** Najostrzejsza kategoria w uprawnieniach właściciela (wybór kategorii przy zapisie). */
  maxRating: CardRating;
  /** Zalogowany może zapisać kartę jako prywatną; gość tylko publiczną. */
  ownerKind: "guest" | "user";
  context: ContextUsageView;
}

/** Zdarzenia SSE z POST /api/sessions/[id]/messages. */
export type StreamEvent =
  | { type: "queue"; position: number }
  | { type: "start" }
  | { type: "thinking" }
  | { type: "token"; text: string }
  | { type: "done"; message: StoredMessage; context: ContextUsageView; truncated: boolean }
  /** Przerwane przyciskiem Stop; `message` = zapisany fragment (null, gdy nic nie powstało). */
  | { type: "stopped"; message: StoredMessage | null; context: ContextUsageView }
  | { type: "error"; code: StreamErrorCode };

export type StreamErrorCode = "timeout" | "provider" | "empty" | "internal";
