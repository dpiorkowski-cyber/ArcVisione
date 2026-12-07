// Odpowiedź modelu podzielona na prozę i bloki ```text (z etykietą z linii nad blokiem).
// Modyfikator: czat pokazuje bloki jako „Zmieniono w karcie: …”, a historia wysyłana do
// modelu zastępuje stare bloki krótką notką (bieżąca karta jest w pierwszej wiadomości).
// Czyste funkcje (klient i serwer).

export type ReplyPart =
  | { kind: "text"; text: string }
  | { kind: "block"; label: string; content: string; closed: boolean };

const FENCE = /^\s*```[\w-]*\s*$/;
/** Etykieta bloku: krótka linia tuż nad nim (bez zdań komentarza). */
const LABEL_MAX = 40;

export function splitReply(content: string): ReplyPart[] {
  const lines = content.split(/\r?\n/);
  const parts: ReplyPart[] = [];
  let text: string[] = [];
  let block: string[] | null = null;
  let label = "";

  const flushText = () => {
    const joined = text.join("\n");
    if (joined.trim()) parts.push({ kind: "text", text: joined.replace(/^\n+|\n+$/g, "") });
    text = [];
  };

  for (const line of lines) {
    if (block) {
      if (FENCE.test(line)) {
        parts.push({ kind: "block", label, content: block.join("\n"), closed: true });
        block = null;
      } else {
        block.push(line);
      }
      continue;
    }
    if (FENCE.test(line)) {
      // Krótka linia tuż nad blokiem to jego etykieta, nie proza.
      const last = text.findLastIndex((l) => l.trim());
      const candidate = last >= 0 ? text[last]!.replace(/[*_#:]/g, "").trim() : "";
      label = "";
      if (last === text.length - 1 && candidate && candidate.length <= LABEL_MAX) {
        label = candidate;
        text = text.slice(0, last);
      }
      flushText();
      block = [];
      continue;
    }
    text.push(line);
  }
  // Niedomknięty blok (ucięta odpowiedź) też jest blokiem.
  if (block) parts.push({ kind: "block", label, content: block.join("\n"), closed: false });
  flushText();
  return parts;
}

export function hasBlocks(content: string): boolean {
  return splitReply(content).some((p) => p.kind === "block");
}

/**
 * Historia dla modelu (modyfikator): bloki z dawnych odpowiedzi zastąpione notką, że zostały
 * wprowadzone do karty - bieżąca karta i tak jest w pierwszej wiadomości, a stare wersje
 * pól tylko mylą model i zajmują okno kontekstu.
 */
export function compactReply(content: string): string {
  const parts = splitReply(content);
  // Ucięty blok zostaje w całości: „continue” musi widzieć, gdzie model skończył.
  if (
    !parts.some((p) => p.kind === "block") ||
    parts.some((p) => p.kind === "block" && !p.closed)
  ) {
    return content;
  }
  return parts
    .map((p) =>
      p.kind === "text"
        ? p.text
        : // Model kopiował tę notkę do odpowiedzi zamiast bloków (test autora 2026-12-07).
          `[${p.label || "Block"}: applied to the card - see the current card. App note in the history only: never write it yourself, always write full blocks]`,
    )
    .join("\n\n");
}
