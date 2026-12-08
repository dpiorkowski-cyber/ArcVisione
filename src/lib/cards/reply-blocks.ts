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
 * Historia dla modelu (modyfikator, kreatory świata): bloki z dawnych odpowiedzi usunięte -
 * bieżąca karta i tak jest w pierwszej wiadomości, a stare wersje pól tylko mylą model i zajmują
 * okno kontekstu. Bez notki w miejscu bloku: model kopiował każdą notkę („[Block: applied to the
 * card …]”) do odpowiedzi zamiast bloków, także z nakazem „never write it yourself” (testy
 * 2026-12-07 i 2026-12-08, decyzja autora 2026-12-08). Proza i linia statusu zostają.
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
  const prose = parts.flatMap((p) => (p.kind === "text" ? [p.text] : [])).join("\n\n");
  // Odpowiedź z samych bloków: pusta wiadomość asystenta psuje część providerów.
  return prose || "OK.";
}
