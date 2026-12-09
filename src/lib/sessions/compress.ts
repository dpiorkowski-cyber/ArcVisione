import { compactReply } from "@/lib/cards/reply-blocks";
import type { ChatMessage } from "@/lib/llm/gateway";
import { estimateConversationTokens } from "@/lib/llm/tokens";

// Kompresja kontekstu rozmowy kreatora (Faza 5.2, M6; decyzje autora 2026-12-09):
// - włącza się TYLKO wtedy, gdy rozmowa z rezerwą na odpowiedź przekroczyłaby okno kontekstu
//   (Lemonade: LOCAL_LLM_CONTEXT, połączenie: jego okno), nigdy wcześniej;
// - bez modelu: najpierw bloki ze starszych odpowiedzi usunięte (`compactReply`, jak w
//   modyfikatorze), potem najstarsze rundy pominięte;
// - zawsze zostają: pierwsza wiadomość (polecenie startowe / bieżąca karta w modyfikatorze i
//   kreatorze świata), bieżący szkic karty (dopisany do pierwszej wiadomości, gdy pominięte rundy
//   go zawierały) i ostatnia wymiana.
// Działa na wiadomościach dla modelu (`toModelMessages`); zapisana rozmowa się nie zmienia.

export interface FitResult {
  messages: ChatMessage[];
  /** none = bez zmian; compacted = tylko bloki ze starszych odpowiedzi; dropped = też rundy. */
  level: "none" | "compacted" | "dropped";
  /** Liczba pominiętych wiadomości. */
  dropped: number;
}

export interface FitOptions {
  system: string;
  messages: ChatMessage[];
  /** Okno kontekstu (tokeny). */
  limit: number;
  /** Rezerwa na odpowiedź (`maxOutputTokens`). */
  reserve: number;
  /**
   * Dokładna liczba tokenów całego tekstu (tokenizer Lemonade) albo null = tylko szacunek z
   * zapasem. Wołane najwyżej raz; kolejne kroki skalują szacunek tym samym współczynnikiem.
   */
  exactCount?: (text: string) => Promise<number | null>;
  /**
   * Bieżący szkic karty jako tekst: dopisywany do pierwszej wiadomości, gdy pominięte rundy go
   * zawierały. Brak = kreator, w którym pierwsza wiadomość i tak ma bieżący stan.
   */
  draftText?: string;
}

/** Szacunek znaki/4 zaniża polski tekst o ~30% (tokenize.ts): zapas, gdy nie ma tokenizera. */
const ESTIMATE_SAFETY = 1.35;

function joined(system: string, messages: readonly ChatMessage[]): string {
  return [system, ...messages.map((m) => m.content)].join("\n\n");
}

function estimate(system: string, messages: readonly ChatMessage[]): number {
  return estimateConversationTokens([{ content: system }, ...messages]);
}

/** Indeks, od którego zaczyna się ostatnia wymiana (ostatnia odpowiedź modelu i to, co po niej). */
function lastExchangeStart(messages: readonly ChatMessage[]): number {
  const lastAssistant = messages.findLastIndex((m) => m.role === "assistant");
  const lastUser = messages.findLastIndex((m) => m.role === "user");
  const start =
    lastUser > lastAssistant
      ? lastAssistant
      : messages.findLastIndex((m, i) => m.role === "user" && i < lastAssistant);
  return Math.max(1, start === -1 ? messages.length - 1 : start);
}

export async function fitToContext(options: FitOptions): Promise<FitResult> {
  const { system, messages, limit, reserve } = options;
  const budget = limit - reserve;

  // Współczynnik: dokładna liczba / szacunek (raz), a bez tokenizera zapas na polski.
  let ratio = ESTIMATE_SAFETY;
  const quick = estimate(system, messages);
  // Daleko od limitu nawet z zapasem: bez pytania tokenizera.
  if (quick * ESTIMATE_SAFETY <= budget) return { messages, level: "none", dropped: 0 };
  const exact = (await options.exactCount?.(joined(system, messages))) ?? null;
  if (exact !== null && quick > 0) ratio = exact / quick;
  const fits = (list: readonly ChatMessage[]) => estimate(system, list) * ratio <= budget;
  if (fits(messages)) return { messages, level: "none", dropped: 0 };

  // Krok 1: bloki ze starszych odpowiedzi (ostatnia odpowiedź zostaje w całości).
  const lastAssistant = messages.findLastIndex((m) => m.role === "assistant");
  const compacted = messages.map((m, i) =>
    m.role === "assistant" && i !== lastAssistant ? { ...m, content: compactReply(m.content) } : m,
  );
  const changed = compacted.some((m, i) => m.content !== messages[i].content);
  const step1: FitResult = changed
    ? { messages: compacted, level: "compacted", dropped: 0 }
    : { messages, level: "none", dropped: 0 };
  if (fits(compacted)) return step1;

  // Krok 2: najstarsze rundy po kolei (od drugiej wiadomości), do ostatniej wymiany.
  const tailStart = lastExchangeStart(compacted);
  const withDraft = (list: ChatMessage[]): ChatMessage[] => {
    if (!options.draftText?.trim() || list.length === 0) return list;
    const [first, ...rest] = list;
    return [{ ...first, content: `${first.content}\n\n${options.draftText.trim()}` }, ...rest];
  };
  let dropFrom = 1;
  let candidate = compacted;
  while (dropFrom < tailStart) {
    // Rundy usuwane parami, żeby role dalej się przeplatały (user / assistant).
    dropFrom = Math.min(dropFrom + 2, tailStart);
    candidate = withDraft([compacted[0], ...compacted.slice(dropFrom)]);
    if (fits(candidate)) break;
  }
  // Nic do pominięcia (tylko start i ostatnia wymiana): sam krok 1 albo bez zmian.
  if (dropFrom === 1) return step1;
  // Nawet sama pierwsza wiadomość i ostatnia wymiana się nie mieszczą: wysyłamy najkrótszą wersję
  // (provider / Lemonade zgłosi błąd albo utnie - jak bez kompresji).
  return { messages: candidate, level: "dropped", dropped: dropFrom - 1 };
}

/**
 * Bieżący szkic karty do pierwszej wiadomości po pominięciu rund (kreatory postaci). Tekst po
 * angielsku, jak polecenia recipe; tylko niepuste pola.
 */
export function draftContextText(draft: {
  name: string;
  description: string;
  firstMessage: string;
  tags: readonly string[];
}): string {
  const parts = [
    draft.name.trim() && `Name: ${draft.name.trim()}`,
    draft.description.trim() && `Description:\n${draft.description.trim()}`,
    draft.firstMessage.trim() && `First Message:\n${draft.firstMessage.trim()}`,
    draft.tags.length > 0 && `Tags: ${draft.tags.join(", ")}`,
  ].filter(Boolean);
  return parts.length ? `CURRENT CARD DRAFT:\n${parts.join("\n\n")}` : "";
}
