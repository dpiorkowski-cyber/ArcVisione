import { estimateTokens } from "@/lib/llm/tokens";
import { syncTagsSection } from "./description-sections";
import { parseAssistantMessage, type ParseOptions } from "./parser";
import { applyPendingSection, mergeModelDescription } from "./section-merge";
import { applySceneVariant, modelSceneLine, type SceneVariant } from "./scene-header";
import {
  editableFields,
  type CardDraft,
  type CardFields,
  type DraftFields,
  type EditableField,
  type UserPersona,
} from "./schema";

// Łączenie wyników parsera ze szkicem karty. Czyste funkcje (klient i serwer).

export function applyParsed(draft: CardDraft, parsed: ReturnType<typeof parseAssistantMessage>) {
  const next: CardDraft = { ...draft, pending: { ...draft.pending } };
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
  if (parsed.description !== undefined || parsed.firstMessage !== undefined) {
    next.warnings = parsed.warnings;
  } else if (
    parsed.warnings.includes("partial_description") ||
    parsed.warnings.includes("edit_not_found")
  ) {
    next.warnings = parsed.warnings;
  }
  return next;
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
