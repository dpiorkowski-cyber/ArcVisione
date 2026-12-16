import { estimateTokens } from "@/lib/llm/tokens";
import {
  emptyEntry,
  LOREBOOK_LIMITS,
  type EntryCategory,
  type EntryFields,
} from "@/lib/lorebooks/schema";
import { worldEntryDefaults, type ParsedEntry } from "@/lib/lorebooks/world-blocks";
import { syncTagsSection } from "./description-sections";
import { parseAssistantMessage, type ParseOptions } from "./parser";
import { applyPendingSection, mergeModelDescription } from "./section-merge";
import { applySceneVariant, modelSceneLine, type SceneVariant } from "./scene-header";
import {
  editableFields,
  CARD_LIMITS,
  type CardDraft,
  type CardFields,
  type DraftEntry,
  type DraftFields,
  type EditableField,
  type UserPersona,
} from "./schema";

// Łączenie wyników parsera ze szkicem karty. Czyste funkcje (klient i serwer).

export function applyParsed(draft: CardDraft, parsed: ReturnType<typeof parseAssistantMessage>) {
  const next: CardDraft = { ...draft, pending: { ...draft.pending } };
  // Kreator świata: cały etap startu bez bloku „First Message” (same „Alternate Greeting”, test
  // autora 2026-12-07) - karta bez First Message dostaje pierwszy wariant, reszta zostaje
  // wariantami. Karta ST bez First Message nie ma czym zacząć rozmowy.
  if (
    parsed.firstMessage === undefined &&
    parsed.greetingsReplaceAll &&
    (parsed.alternateGreetings?.length ?? 0) > 1 &&
    !draft.firstMessage.trim() &&
    !draft.edited.firstMessage
  ) {
    const [first, ...rest] = parsed.alternateGreetings!;
    parsed = { ...parsed, firstMessage: first, alternateGreetings: rest };
  }
  // Kreator świata: jeden wariant startu bez pełnego etapu = poprawka tego, który jest najbardziej
  // podobny (albo nowy wariant), a nie zastąpienie całej listy.
  if (parsed.alternateGreetings && !parsed.greetingsReplaceAll) {
    const base = draft.edited.alternateGreetings
      ? (draft.pending.alternateGreetings ?? draft.alternateGreetings ?? [])
      : (draft.alternateGreetings ?? []);
    parsed = { ...parsed, alternateGreetings: mergeGreetings(base, parsed.alternateGreetings) };
  }
  if (parsed.lorebookEntries?.length) {
    next.lorebook = {
      ...draft.lorebook,
      entries: mergeEntries(draft.lorebook.entries, parsed.lorebookEntries),
    };
  }
  // Znacznik sceny od modelu: zapamiętany (przełącznik model / stałe), w tekście wybrany wariant.
  if (parsed.firstMessage !== undefined) {
    const modelLine = modelSceneLine(parsed.firstMessage);
    if (modelLine) {
      next.scene = { ...draft.scene, model: modelLine };
      parsed = {
        ...parsed,
        firstMessage: applySceneVariant(parsed.firstMessage, draft.scene.variant, modelLine),
      };
    }
  }
  if (parsed.description !== undefined) {
    const incoming = parsed.description;
    if (draft.edited.description) {
      // Description poprawiony ręcznie: sekcja po sekcji (puste i nietknięte od razu,
      // poprawione przez użytkownika jako osobne propozycje).
      const merged = mergeModelDescription(draft.description, draft.descriptionModel, incoming);
      const conflicts = new Map(merged.conflicts.map((p) => [p.key, p]));
      const touched = new Set(merged.touched);
      next.description = merged.description;
      next.pendingSections = [
        ...draft.pendingSections.filter((p) => !touched.has(p.key)),
        ...conflicts.values(),
      ];
      delete next.pending.description;
      if (next.pendingSections.length === 0 && next.description === incoming) {
        next.edited = { ...draft.edited, description: false };
      }
    } else {
      next.description = incoming;
      next.pendingSections = [];
      delete next.pending.description;
    }
    next.descriptionModel = incoming;
  }
  for (const field of editableFields) {
    const value = parsed[field];
    if (value === undefined || field === "description") continue;
    if (draft.edited[field]) {
      (next.pending as Record<EditableField, unknown>)[field] = value;
    } else {
      (next as Record<EditableField, unknown>)[field] = value;
      delete next.pending[field];
    }
  }
  // Nowe tagi od modelu trafiają też do sekcji [Tags] Description (model o niej zapomina).
  // Description poprawiony ręcznie zostaje nietknięty.
  if (parsed.tags !== undefined && !draft.edited.description) {
    next.description = syncTagsSection(next.description, next.tags);
  }
  // Persona usera: poprawiona ręcznie czeka jako propozycja modelu (jak inne pola).
  if (parsed.userPersona) {
    if (draft.edited.userPersona) next.pendingPersona = parsed.userPersona;
    else {
      next.userPersona = parsed.userPersona;
      next.pendingPersona = null;
    }
  }
  if (parsed.tokenEstimate !== undefined) next.tokenEstimate = parsed.tokenEstimate;
  if (parsed.phaseStatus) next.phaseStatus = parsed.phaseStatus;
  if (
    parsed.description !== undefined ||
    parsed.firstMessage !== undefined ||
    parsed.lorebookEntries?.length ||
    parsed.alternateGreetings?.length
  ) {
    next.warnings = parsed.warnings;
  } else if (
    parsed.warnings.includes("partial_description") ||
    parsed.warnings.includes("edit_not_found") ||
    parsed.warnings.includes("blocks_omitted")
  ) {
    next.warnings = parsed.warnings;
  }
  return next;
}

function wordSet(text: string): Set<string> {
  return new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
}

function similarity(a: string, b: string): number {
  const x = wordSet(a);
  const y = wordSet(b);
  if (x.size === 0 || y.size === 0) return 0;
  let common = 0;
  for (const w of x) if (y.has(w)) common++;
  return common / Math.min(x.size, y.size);
}

/** Poprawione warianty startu podmieniają najbardziej podobny istniejący, nowe są dopisywane. */
export function mergeGreetings(current: readonly string[], incoming: readonly string[]): string[] {
  const next = [...current];
  for (const greeting of incoming) {
    let best = -1;
    let score = 0.35;
    next.forEach((g, i) => {
      const s = similarity(g, greeting);
      if (s > score) {
        score = s;
        best = i;
      }
    });
    if (best >= 0) next[best] = greeting;
    else if (next.length < CARD_LIMITS.alternateGreetings) next.push(greeting);
  }
  return next;
}

/** Stały klucz wpisu w UI (bez `crypto.randomUUID`, niedostępnego przez HTTP w LAN). */
export function newEntryKey(entries: readonly DraftEntry[], seed: string): string {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const base = `e${entries.length.toString(36)}${hash.toString(36)}`.slice(0, 30);
  const taken = new Set(entries.map((e) => e.key));
  let key = base;
  for (let i = 2; taken.has(key); i++) key = `${base}-${i}`;
  return key;
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Wpisy od modelu: ta sama nazwa = nowa wersja wpisu (poprawiony ręcznie: do `pending`),
 * inna = nowy wpis na końcu (w limicie wpisów).
 */
export function mergeEntries(
  current: readonly DraftEntry[],
  incoming: readonly ParsedEntry[],
): DraftEntry[] {
  const entries = [...current];
  for (const entry of incoming) {
    // Styl pisania jest jeden na lorebook: nowy wpis stylu to nowa wersja istniejącego.
    const isStyle = entry.fields.category === "style";
    const i = entries.findIndex(
      (e) =>
        sameName(e.fields.name, entry.fields.name) || (isStyle && e.fields.category === "style"),
    );
    if (i >= 0) {
      const existing = entries[i]!;
      entries[i] = existing.edited
        ? { ...existing, pending: entry.fields }
        : { ...existing, fields: entry.fields, pending: null, uncertain: entry.uncertain };
    } else if (entries.length < LOREBOOK_LIMITS.entries) {
      entries.push({
        key: newEntryKey(entries, entry.fields.name),
        entryId: null,
        fields: entry.fields,
        stExtra: {},
        edited: false,
        pending: null,
        uncertain: entry.uncertain,
      });
    }
  }
  return entries;
}

/** Ręczna zmiana wpisu (model go potem nie nadpisze, tylko zaproponuje wersję). */
export function editEntry(draft: CardDraft, key: string, fields: EntryFields): CardDraft {
  return mapEntries(draft, (e) => (e.key === key ? { ...e, fields, edited: true } : e));
}

/** Przyjęcie (`accept`) albo odrzucenie wersji modelu dla wpisu poprawionego ręcznie. */
export function resolveEntryPending(
  draft: CardDraft,
  key: string,
  action: "accept" | "reject",
): CardDraft {
  return mapEntries(draft, (e) =>
    e.key !== key || !e.pending
      ? e
      : action === "accept"
        ? { ...e, fields: e.pending, pending: null, edited: false }
        : { ...e, pending: null },
  );
}

export function removeEntry(draft: CardDraft, key: string): CardDraft {
  return {
    ...draft,
    lorebook: { ...draft.lorebook, entries: draft.lorebook.entries.filter((e) => e.key !== key) },
  };
}

export function addEntry(draft: CardDraft, category: EntryCategory): CardDraft {
  const entries = draft.lorebook.entries;
  if (entries.length >= LOREBOOK_LIMITS.entries) return draft;
  const entry: DraftEntry = {
    key: newEntryKey(entries, `${category}-${entries.length}`),
    entryId: null,
    fields: { ...emptyEntry(category), ...worldEntryDefaults(category) },
    stExtra: {},
    edited: true,
    pending: null,
    uncertain: false,
  };
  return { ...draft, lorebook: { ...draft.lorebook, entries: [...entries, entry] } };
}

/** Znacznik „do sprawdzenia” zdjęty przez użytkownika. */
export function clearUncertain(draft: CardDraft, key: string): CardDraft {
  return mapEntries(draft, (e) => (e.key === key ? { ...e, uncertain: false } : e));
}

function mapEntries(draft: CardDraft, fn: (e: DraftEntry) => DraftEntry): CardDraft {
  return { ...draft, lorebook: { ...draft.lorebook, entries: draft.lorebook.entries.map(fn) } };
}

/** Przetwarza odpowiedzi modelu, których szkic jeszcze nie widział. */
export function applyNewMessages(
  draft: CardDraft,
  messages: readonly { role: "user" | "assistant"; content: string }[],
  options: ParseOptions = {},
): CardDraft {
  // Rozmowa krótsza niż przetworzona („Cofnij i popraw” usunął przerwaną odpowiedź):
  // nowe odpowiedzi na tych samych pozycjach muszą zostać przetworzone.
  const parsedThrough = Math.min(draft.parsedThrough, messages.length - 1);
  let next = parsedThrough === draft.parsedThrough ? draft : { ...draft, parsedThrough };
  let previousAssistant: string | undefined;
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.role !== "assistant") continue;
    if (i > parsedThrough) {
      const parsed = parseAssistantMessage(
        m.content,
        previousAssistant,
        options.matchDraft
          ? {
              ...options,
              currentCard: { description: next.description, firstMessage: next.firstMessage },
            }
          : options.collectSections
            ? { ...options, sectionDraft: next.description }
            : options,
      );
      if (options.keepFirstMessage) parsed.firstMessage = undefined;
      next = applyParsed(next, parsed);
    }
    previousAssistant = m.content;
  }
  return { ...next, parsedThrough: Math.max(parsedThrough, messages.length - 1) };
}

/** Ręczna zmiana persony usera (model jej potem nie nadpisuje, tylko proponuje). */
export function editPersona(draft: CardDraft, persona: UserPersona): CardDraft {
  return { ...draft, userPersona: persona, edited: { ...draft.edited, userPersona: true } };
}

/** Przyjęcie wersji persony od modelu. */
export function acceptPendingPersona(draft: CardDraft): CardDraft {
  if (!draft.pendingPersona) return draft;
  return {
    ...draft,
    userPersona: draft.pendingPersona,
    pendingPersona: null,
    edited: { ...draft.edited, userPersona: false },
  };
}

export function editField<F extends EditableField>(
  draft: CardDraft,
  field: F,
  value: DraftFields[F],
): CardDraft {
  const next = { ...draft, [field]: value, edited: { ...draft.edited, [field]: true } };
  // Tagi wpisane ręcznie: sekcja [Tags] w Description też (bez oznaczania Description).
  if (field === "tags") next.description = syncTagsSection(draft.description, value as string[]);
  return next;
}

/**
 * Przełącza wariant znacznika sceny (model / stałe) w First Message i w wersji modelu
 * czekającej w `pending`. Nie oznacza pola jako poprawionego ręcznie.
 */
export function setSceneVariant(draft: CardDraft, variant: SceneVariant): CardDraft {
  const model = draft.scene.model;
  const pending = { ...draft.pending };
  if (pending.firstMessage !== undefined) {
    pending.firstMessage = applySceneVariant(pending.firstMessage, variant, model);
  }
  return {
    ...draft,
    firstMessage: applySceneVariant(draft.firstMessage, variant, model),
    pending,
    scene: { ...draft.scene, variant },
  };
}

/** Przyjmuje wersję modelu dla pola poprawionego ręcznie. */
export function acceptPending(draft: CardDraft, field: EditableField): CardDraft {
  const value = draft.pending[field];
  if (value === undefined) return draft;
  const pending = { ...draft.pending };
  delete pending[field];
  return { ...draft, [field]: value, pending, edited: { ...draft.edited, [field]: false } };
}

/** Przyjęcie albo odrzucenie propozycji modelu dla jednej sekcji Description. */
export function resolvePendingSection(
  draft: CardDraft,
  key: string,
  action: "accept" | "reject",
): CardDraft {
  const pending = draft.pendingSections.find((p) => p.key === key);
  if (!pending) return draft;
  const pendingSections = draft.pendingSections.filter((p) => p.key !== key);
  const description =
    action === "accept" ? applyPendingSection(draft.description, pending) : draft.description;
  // Po przyjęciu wszystkich propozycji tekst = wersja modelu: pole znowu „od modelu”.
  const fromModel = pendingSections.length === 0 && description === draft.descriptionModel;
  return {
    ...draft,
    description,
    pendingSections,
    edited: fromModel ? { ...draft.edited, description: false } : draft.edited,
  };
}

export type CardIssue =
  | "name_missing"
  | "description_missing"
  | "first_message_missing"
  | "macros_literal"
  | "description_long";

export const DESCRIPTION_TOKEN_TARGET = 1200;

/** Problemy z aktualną treścią pól (niezależnie od parsera). */
export function lintCard(fields: CardFields): CardIssue[] {
  const issues: CardIssue[] = [];
  if (!fields.name.trim()) issues.push("name_missing");
  if (!fields.description.trim()) issues.push("description_missing");
  if (!fields.firstMessage.trim()) issues.push("first_message_missing");
  if (/(?<![\w.{])@(char|user)\b/i.test(`${fields.description}\n${fields.firstMessage}`)) {
    issues.push("macros_literal");
  }
  if (estimateTokens(fields.description) > DESCRIPTION_TOKEN_TARGET * 1.25) {
    issues.push("description_long");
  }
  return issues;
}
