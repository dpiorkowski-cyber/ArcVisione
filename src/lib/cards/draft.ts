import { estimateTokens } from "@/lib/llm/tokens";
import { parseAssistantMessage, type ParseOptions } from "./parser";
import {
  editableFields,
  type CardDraft,
  type CardFields,
  type DraftFields,
  type EditableField,
} from "./schema";

// Łączenie wyników parsera ze szkicem karty. Czyste funkcje (klient i serwer).

export function applyParsed(draft: CardDraft, parsed: ReturnType<typeof parseAssistantMessage>) {
  const next: CardDraft = { ...draft, pending: { ...draft.pending } };
  for (const field of editableFields) {
    const value = parsed[field];
    if (value === undefined) continue;
    if (draft.edited[field]) {
      (next.pending as Record<EditableField, unknown>)[field] = value;
    } else {
      (next as Record<EditableField, unknown>)[field] = value;
      delete next.pending[field];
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
  let next = draft;
  let previousAssistant: string | undefined;
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.role !== "assistant") continue;
    if (i > draft.parsedThrough) {
      const parsed = parseAssistantMessage(
        m.content,
        previousAssistant,
        options.matchDraft
          ? {
              ...options,
              currentCard: { description: next.description, firstMessage: next.firstMessage },
            }
          : options,
      );
      if (options.keepFirstMessage) parsed.firstMessage = undefined;
      next = applyParsed(next, parsed);
    }
    previousAssistant = m.content;
  }
  return { ...next, parsedThrough: Math.max(draft.parsedThrough, messages.length - 1) };
}

export function editField<F extends EditableField>(
  draft: CardDraft,
  field: F,
  value: DraftFields[F],
): CardDraft {
  return { ...draft, [field]: value, edited: { ...draft.edited, [field]: true } };
}

/** Przyjmuje wersję modelu dla pola poprawionego ręcznie. */
export function acceptPending(draft: CardDraft, field: EditableField): CardDraft {
  const value = draft.pending[field];
  if (value === undefined) return draft;
  const pending = { ...draft.pending };
  delete pending[field];
  return { ...draft, [field]: value, pending, edited: { ...draft.edited, [field]: false } };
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
