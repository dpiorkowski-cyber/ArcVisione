"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  acceptPending,
  acceptPendingPersona,
  addEntry as addDraftEntry,
  applyNewMessages,
  clearUncertain,
  editEntry as editDraftEntry,
  editField,
  editPersona,
  removeEntry as removeDraftEntry,
  resolveEntryPending,
  resolvePendingSection,
  setSceneVariant,
} from "@/lib/cards/draft";
import type { EntryCategory, EntryFields } from "@/lib/lorebooks/schema";
import type { ParseOptions } from "@/lib/cards/parser";
import type { SceneVariant } from "@/lib/cards/scene-header";
import type { CardDraft, DraftFields, EditableField, UserPersona } from "@/lib/cards/schema";
import type { StoredMessage } from "@/lib/sessions/types";

const SAVE_DELAY_MS = 800;

export type SaveState = "saved" | "saving" | "error";

/** Treść wysyłana na serwer (imageKey ustawia wyłącznie upload). */
function serialize(draft: CardDraft): string {
  const { imageKey: _imageKey, ...body } = draft;
  void _imageKey;
  return JSON.stringify(body);
}

/**
 * Szkic karty: auto-wypełnianie z odpowiedzi modelu, edycja ręczna,
 * zapis na serwer z opóźnieniem (PUT /api/sessions/[id]/draft).
 */
export function useCardDraft(
  sessionId: string,
  initial: CardDraft,
  messages: StoredMessage[],
  parseOptions: ParseOptions = {},
) {
  const [draft, setDraft] = useState(() => applyNewMessages(initial, messages, parseOptions));
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastSaved = useRef(serialize(initial));
  const pendingBody = useRef<string | null>(null);

  // Nowe odpowiedzi modelu -> parser -> szkic (aktualizacja w trakcie renderu,
  // wzorzec React dla stanu zależnego od propsów, bez dodatkowego efektu).
  const [seenMessages, setSeenMessages] = useState(messages);
  if (messages !== seenMessages) {
    setSeenMessages(messages);
    setDraft((d) => applyNewMessages(d, messages, parseOptions));
  }

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const body = pendingBody.current;
    if (body === null) return;
    pendingBody.current = null;
    try {
      const res = await fetch(`/api/sessions/${sessionId}/draft`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body,
      });
      if (!res.ok) throw new Error(String(res.status));
      lastSaved.current = body;
      if (pendingBody.current === null) setSaveState("saved");
    } catch {
      setSaveState("error");
    }
  }, [sessionId]);

  // Każda realna zmiana szkicu -> zapis z opóźnieniem.
  useEffect(() => {
    const body = serialize(draft);
    if (body === lastSaved.current) return;
    pendingBody.current = body;
    setSaveState("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
  }, [draft, flush]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const edit = useCallback(<F extends EditableField>(field: F, value: DraftFields[F]) => {
    setDraft((d) => editField(d, field, value));
  }, []);

  const accept = useCallback((field: EditableField) => {
    setDraft((d) => acceptPending(d, field));
  }, []);

  const resolveSection = useCallback((key: string, action: "accept" | "reject") => {
    setDraft((d) => resolvePendingSection(d, key, action));
  }, []);

  const setImageKey = useCallback((imageKey: string) => {
    setDraft((d) => ({ ...d, imageKey }));
  }, []);

  const sceneVariant = useCallback((variant: SceneVariant) => {
    setDraft((d) => setSceneVariant(d, variant));
  }, []);

  const persona = useCallback((value: UserPersona) => {
    setDraft((d) => editPersona(d, value));
  }, []);

  const acceptPersona = useCallback(() => {
    setDraft((d) => acceptPendingPersona(d));
  }, []);

  // Kreator świata: wpisy lorebooka w szkicu.
  const editEntry = useCallback((key: string, fields: EntryFields) => {
    setDraft((d) => editDraftEntry(d, key, fields));
  }, []);
  const resolveEntry = useCallback((key: string, action: "accept" | "reject") => {
    setDraft((d) => resolveEntryPending(d, key, action));
  }, []);
  const removeEntry = useCallback((key: string) => {
    setDraft((d) => removeDraftEntry(d, key));
  }, []);
  const addEntry = useCallback((category: EntryCategory) => {
    setDraft((d) => addDraftEntry(d, category));
  }, []);
  const confirmEntry = useCallback((key: string) => {
    setDraft((d) => clearUncertain(d, key));
  }, []);

  return {
    draft,
    saveState,
    editEntry,
    resolveEntry,
    removeEntry,
    addEntry,
    confirmEntry,
    edit,
    accept,
    resolveSection,
    setImageKey,
    sceneVariant,
    persona,
    acceptPersona,
    flush,
  };
}
