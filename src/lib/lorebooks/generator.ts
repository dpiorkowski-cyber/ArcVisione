import { parseAssistantMessage } from "@/lib/cards/parser";
import { intimacyForRating, type CardRating } from "@/lib/cards/rating";
import { getVisibleCard } from "@/lib/cards/store";
import type { Viewer } from "@/lib/cards/visibility";
import type { ChatMessage } from "@/lib/llm/gateway";
import type { RecipeLanguage } from "@/lib/recipes/languages";
import { getRecipe } from "@/lib/recipes/loader";
import { namePoolText } from "@/lib/names/pool";
import { renderRecipe } from "@/lib/recipes/render";
import type { EntryCategory, EntryFields } from "./schema";
import { proposeEntryVersion, type EntryView, type LorebookView } from "./store";
import type { ParsedEntry } from "./world-blocks";
import { entryBlockText, lorebookIndexText } from "./world-state";

// Generator wpisów lorebooka (K11, D10): nowe wpisy wybranego typu albo poprawki zaznaczonych.
// Treść poleceń jest w recipe `lorebook-entry-generator.yaml`; tu tylko dane dla parametrów.
// Wyniki „new” to propozycje (dodaje je użytkownik), „revise” trafia do `pending` przy wpisie.

export const GENERATOR_MAX_ENTRIES = 8;

export type GeneratorTask = "new" | "revise";

export interface GeneratorRequest {
  task: GeneratorTask;
  entryType: EntryCategory | "any";
  count: number;
  request?: string;
  selectedIds: string[];
  chatLanguage: RecipeLanguage;
  cardLanguage: RecipeLanguage;
  /** Ucięta poprzednia odpowiedź („Kontynuuj”). */
  previous?: string;
}

export function viewFields(e: EntryView): EntryFields {
  return {
    name: e.name,
    category: e.category,
    keys: e.keys,
    secondaryKeys: e.secondaryKeys,
    selective: e.selective,
    selectiveLogic: e.selectiveLogic,
    content: e.content,
    constant: e.constant,
    enabled: e.enabled,
    position: e.position,
    insertionOrder: e.insertionOrder,
    sticky: e.sticky,
    matchWholeWords: e.matchWholeWords,
  };
}

/**
 * Opis świata dla modelu: Description karty WORLD podpiętej do lorebooka (albo karty postaci),
 * tylko widocznej dla oglądającego (visibility.ts); inaczej opis lorebooka.
 */
export async function generatorWorld(viewer: Viewer, book: LorebookView): Promise<string> {
  const card = book.cards.find((c) => c.kind === "WORLD") ?? book.cards[0];
  if (card) {
    const view = await getVisibleCard(viewer, card.id);
    if (view?.description.trim()) return view.description;
  }
  return book.description.trim();
}

/** Prompt systemowy i wiadomości dla gatewaya. Kategoria = min(lorebook, uprawnienia). */
export function generatorPrompt(
  book: LorebookView,
  req: GeneratorRequest,
  world: string,
  maxRating: CardRating,
): { system: string; messages: ChatMessage[] } {
  const recipe = getRecipe("lorebook-generator");
  const selected = book.entries.filter((e) => req.selectedIds.includes(e.id));
  const rendered = renderRecipe(
    recipe,
    {
      task: req.task,
      entry_type: req.entryType,
      count: String(req.count),
      world,
      lorebook_index:
        book.entries.length > 0
          ? lorebookIndexText(
              book.entries.map((e) => ({ fields: viewFields(e), uncertain: e.uncertain })),
            )
          : undefined,
      selected_entries:
        selected.length > 0
          ? selected.map((e) => entryBlockText(viewFields(e))).join("\n\n")
          : undefined,
      request: req.request,
      chat_language: req.chatLanguage,
      card_language: req.cardLanguage,
      nsfw: intimacyForRating(maxRating),
      // Pula imion losowana przy każdym wywołaniu (generator nie ma sesji).
      name_pool: namePoolText(),
    },
    { maxRating },
  );
  const messages: ChatMessage[] = [{ role: "user", content: rendered.firstUserMessage }];
  if (req.previous) {
    messages.push(
      { role: "assistant", content: req.previous },
      { role: "user", content: "continue" },
    );
  }
  return { system: rendered.system, messages };
}

/**
 * Wpisy z odpowiedzi modelu (ten sam format bloków co kreator świata). Po „Kontynuuj”: wpisy z
 * uciętej części + dokończone (ta sama nazwa = wersja dokończona).
 */
export function parseGenerated(text: string, previous?: string): ParsedEntry[] {
  const parse = (t: string, prev?: string) =>
    parseAssistantMessage(t, prev, { world: true }).lorebookEntries ?? [];
  const merged = new Map<string, ParsedEntry>();
  for (const e of [...(previous ? parse(previous) : []), ...parse(text, previous)]) {
    merged.set(e.fields.name.trim().toLowerCase(), e);
  }
  return [...merged.values()].slice(0, GENERATOR_MAX_ENTRIES);
}

/**
 * „Popraw zaznaczone”: wersja modelu do `pending` przy wpisie (po nazwie; jeden zaznaczony wpis
 * i jeden wynik - bez względu na nazwę). Model zmienia tylko klucze i treść; ustawienia ST wpisu
 * zostają. Zwraca id wpisów z propozycją.
 */
export async function applyRevision(
  viewer: Viewer,
  book: LorebookView,
  selectedIds: readonly string[],
  parsed: readonly ParsedEntry[],
): Promise<string[]> {
  const selected = book.entries.filter((e) => selectedIds.includes(e.id));
  const byName = new Map(selected.map((e) => [e.name.trim().toLowerCase(), e]));
  const revised: string[] = [];
  for (const p of parsed) {
    const target =
      byName.get(p.fields.name.trim().toLowerCase()) ??
      (selected.length === 1 && parsed.length === 1 ? selected[0] : undefined);
    if (!target || revised.includes(target.id) || !p.fields.content.trim()) continue;
    const fields: EntryFields = {
      ...viewFields(target),
      keys: p.fields.keys.length > 0 ? p.fields.keys : target.keys,
      content: p.fields.content,
    };
    const result = await proposeEntryVersion(viewer, book.id, target.id, fields, {
      alwaysPending: true,
    });
    if (result.ok) revised.push(target.id);
  }
  return revised;
}
