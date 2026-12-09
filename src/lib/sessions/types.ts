import type { CreatorMode } from "@/lib/recipes/schema";
import type { CardRating } from "@/lib/cards/rating";
import { z } from "zod";
import type { CardDraft } from "@/lib/cards/schema";
import type { ExpectedSection } from "@/lib/cards/expected-sections";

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

/**
 * Model sesji widziany w UI (Faza 5): lokalny, własne połączenie (bez klucza) albo
 * połączenie usunięte w trakcie sesji (`missing` - generowanie zwróci provider_missing).
 */
export type SessionProviderView =
  | { kind: "local" }
  | { kind: "public"; id: string; label: string; model: string }
  | { kind: "missing" };

/** Dane sesji przekazywane do UI. Bez promptu systemowego. */
export interface SessionView {
  id: string;
  mode: CreatorMode;
  recipeTitle: string;
  activities: string[];
  /** Sekcje Description z układu recipe (puste = edytor bez listy sekcji do wypełnienia). */
  descriptionSections: ExpectedSection[];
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
  provider: SessionProviderView;
  context: ContextUsageView;
}

/** Zdarzenia SSE z POST /api/sessions/[id]/messages. */
export type StreamEvent =
  | { type: "queue"; position: number }
  | { type: "start" }
  | { type: "thinking" }
  | { type: "token"; text: string }
  /** Pętla powtórzeń: dotychczasowy tekst odrzucony, model odpowiada od nowa. */
  | { type: "restart" }
  /**
   * Rozmowa nie mieściła się w oknie kontekstu (M6): model dostał wersję skróconą (bloki ze
   * starszych odpowiedzi usunięte, `dropped` najstarszych wiadomości pominiętych).
   */
  | { type: "compressed"; dropped: number }
  | { type: "done"; message: StoredMessage; context: ContextUsageView; truncated: boolean }
  /** Przerwane przyciskiem Stop; `message` = zapisany fragment (null, gdy nic nie powstało). */
  | { type: "stopped"; message: StoredMessage | null; context: ContextUsageView }
  | { type: "error"; code: StreamErrorCode };

/** `provider_missing`: połączenie sesji zostało usunięte (Faza 5). */
export type StreamErrorCode =
  | "timeout"
  | "provider"
  | "empty"
  /** Model dwa razy wpadł w pętlę powtórzeń (tekst odrzucony). */
  | "repetition"
  | "provider_missing"
  /** Klucza połączenia nie da się odszyfrować (zmieniony APP_ENCRYPTION_KEY). */
  | "provider_key"
  | "internal";
