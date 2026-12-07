import type { CardDraft } from "@/lib/cards/schema";
import { keyMatches } from "./match";

// Kreator świata (K9): CURRENT WORLD STATE w pierwszej wiadomości do modelu. Zamiast całej
// historii bloków model dostaje bieżący szkic: pełny Description i narratora, indeks lorebooka
// (nazwa, typ, klucze, pierwsze zdanie) i pełną treść tylko tych wpisów, o których mowa w
// ostatniej wiadomości użytkownika. Dzięki temu długa sesja mieści się w oknie kontekstu.

const EMPTY = "Nothing yet.";
const FIRST_SENTENCE_MAX = 160;
/** Pełne wpisy wspomniane przez użytkownika - najwyżej tyle (reszta jako indeks). */
const FULL_ENTRIES_MAX = 6;

function firstSentence(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const end = flat.search(/[.!?](\s|$)/);
  const sentence = end >= 0 ? flat.slice(0, end + 1) : flat;
  return sentence.length > FIRST_SENTENCE_MAX
    ? `${sentence.slice(0, FIRST_SENTENCE_MAX - 1)}…`
    : sentence;
}

function block(label: string, text: string): string {
  return `${label}\n\`\`\`text\n${text.trim()}\n\`\`\``;
}

/** Wpisy wymienione w wiadomości użytkownika (nazwa albo klucz, reguły ST bez całych słów). */
export function mentionedEntries(draft: CardDraft, message: string): number[] {
  const text = message.trim();
  if (!text) return [];
  const found: number[] = [];
  draft.lorebook.entries.forEach((entry, index) => {
    const { name, keys } = entry.fields;
    const hit = [name, ...keys]
      .filter((k) => k.trim().length >= 3)
      .some((k) => keyMatches(text, k, { matchWholeWords: false, caseSensitive: false }));
    if (hit) found.push(index);
  });
  return found.slice(0, FULL_ENTRIES_MAX);
}

/** Tekst parametru `world_state` recipe świata (bieżący szkic). */
export function worldStateText(draft: CardDraft, lastUserMessage = ""): string {
  const parts: string[] = [];
  if (draft.description.trim()) parts.push(block("Description", draft.description));
  if (draft.systemPrompt?.trim()) parts.push(block("System Prompt", draft.systemPrompt));
  if (draft.postHistory?.trim()) {
    parts.push(block("Post-History Instructions", draft.postHistory));
  }

  const entries = draft.lorebook.entries;
  if (entries.length > 0) {
    const index = entries.map((e) => {
      const f = e.fields;
      const flags = [f.constant ? "always" : null, e.uncertain ? "uncertain" : null]
        .filter(Boolean)
        .join(", ");
      return `- ${f.name || "(no name)"} [${f.category}${flags ? `, ${flags}` : ""}] keys: ${
        f.keys.join(", ") || "-"
      } :: ${firstSentence(f.content)}`;
    });
    parts.push(`Lorebook index (${entries.length} entries):\n${index.join("\n")}`);
    for (const i of mentionedEntries(draft, lastUserMessage)) {
      const f = entries[i]!.fields;
      parts.push(
        block(
          `Lorebook entry: ${f.name}`,
          `Type: ${f.category}\nKeys: ${f.keys.join(", ")}\n\n${f.content}`,
        ),
      );
    }
  }

  if (draft.firstMessage.trim()) parts.push(block("First Message", draft.firstMessage));
  (draft.alternateGreetings ?? []).forEach((g, i) => {
    parts.push(`Alternate Greeting ${i + 1}: ${firstSentence(g.replace(/^\[[^\]]*\]\s*/, ""))}`);
  });
  if (draft.tags.length > 0) parts.push(`Tags: ${draft.tags.join(", ")}`);
  return parts.length > 0 ? parts.join("\n\n") : EMPTY;
}
