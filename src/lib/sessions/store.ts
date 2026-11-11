import { z } from "zod";
import { extractName } from "@/lib/cards/parser";
import { cardDraftSchema, emptyDraft, type CardDraft } from "@/lib/cards/schema";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { ChatMessage } from "@/lib/llm/gateway";
import { contextUsage, estimateConversationTokens } from "@/lib/llm/tokens";
import { getRecipe } from "@/lib/recipes/loader";
import { renderRecipe, renderTemplate, resolveParams } from "@/lib/recipes/render";
import {
  modeToRecipeKey,
  recipeKeySchema,
  type CreatorMode,
  type RecipeKey,
} from "@/lib/recipes/schema";
import {
  storedMessagesSchema,
  type ContextUsageView,
  type SessionView,
  type StoredMessage,
} from "./types";

// Sesje kreatora (CreatorSession). Dostęp tylko dla właściciela (guest_id;
// od Fazy 4 także userId). Wiadomość system nie jest zapisywana: renderuje się
// ją z recipe i zapisanych parametrów.

const paramsSchema = z.record(z.string(), z.string());

const recipeKeyToMode: Record<RecipeKey, CreatorMode> = {
  builder: "full",
  quick: "quick",
  "first-message": "first-message",
};

export interface LoadedSession {
  id: string;
  recipeKey: RecipeKey;
  recipeVersion: string;
  params: Record<string, string>;
  messages: StoredMessage[];
  draft: CardDraft;
}

export interface Owner {
  guestId: string;
}

export async function createSession(
  owner: Owner,
  mode: CreatorMode,
  input: Record<string, string | undefined>,
): Promise<string> {
  const recipeKey = modeToRecipeKey[mode];
  const recipe = getRecipe(recipeKey);
  // Faza 1: każdy jest gościem, więc NSFW zawsze wyłączone.
  const rendered = renderRecipe(recipe, input, { nsfwAllowed: false });
  const messages: StoredMessage[] = [
    { role: "user", content: rendered.firstUserMessage, createdAt: new Date().toISOString() },
  ];

  // First Message Builder: wklejony Description od razu trafia do szkicu karty.
  const draft = emptyDraft();
  const pastedCard = rendered.params.card;
  if (pastedCard) {
    draft.description = pastedCard;
    draft.name = extractName(pastedCard) ?? "";
  }

  const row = await db.creatorSession.create({
    data: {
      guestId: owner.guestId,
      recipeKey,
      recipeVersion: recipe.version,
      params: JSON.stringify(rendered.params),
      providerRef: "local",
      messages: JSON.stringify(messages),
      draft: JSON.stringify(draft),
      status: "ACTIVE",
    },
    select: { id: true },
  });
  return row.id;
}

export async function loadSession(id: string, owner: Owner): Promise<LoadedSession | null> {
  const row = await db.creatorSession.findFirst({
    where: { id, guestId: owner.guestId, status: "ACTIVE" },
  });
  if (!row) return null;
  return {
    id: row.id,
    recipeKey: recipeKeySchema.parse(row.recipeKey),
    recipeVersion: row.recipeVersion,
    params: paramsSchema.parse(JSON.parse(row.params)),
    messages: storedMessagesSchema.parse(JSON.parse(row.messages)),
    draft: parseDraft(row.draft),
  };
}

function parseDraft(raw: string | null): CardDraft {
  if (!raw) return emptyDraft();
  const parsed = cardDraftSchema.safeParse(JSON.parse(raw));
  return parsed.success ? parsed.data : emptyDraft();
}

/**
 * Atomowa zmiana szkicu (odczyt + zapis w jednej transakcji), żeby równoległy
 * zapis pól i upload obrazu nie nadpisały sobie zmian. Zwraca nowy szkic.
 */
export async function updateDraft(
  id: string,
  mutate: (current: CardDraft) => CardDraft,
): Promise<CardDraft> {
  return db.$transaction(async (tx) => {
    const row = await tx.creatorSession.findUniqueOrThrow({
      where: { id },
      select: { draft: true },
    });
    const next = mutate(parseDraft(row.draft));
    await tx.creatorSession.update({ where: { id }, data: { draft: JSON.stringify(next) } });
    return next;
  });
}

/** Czy gość ma sesję, której szkic używa danego obrazu (kontrola dostępu do obrazów). */
export async function ownsImage(owner: Owner, imageKey: string): Promise<boolean> {
  const count = await db.creatorSession.count({
    where: { guestId: owner.guestId, draft: { contains: `"imageKey":"${imageKey}"` } },
  });
  return count > 0;
}

/** Karta utworzona z zakończonej sesji (do przekierowania ze starego linku kreatora). */
export async function finishedSessionCardId(id: string, owner: Owner): Promise<string | null> {
  const row = await db.creatorSession.findFirst({
    where: { id, guestId: owner.guestId, status: "FINISHED" },
    select: { cardId: true },
  });
  return row?.cardId ?? null;
}

export async function saveMessages(id: string, messages: StoredMessage[]): Promise<void> {
  await db.creatorSession.update({
    where: { id },
    data: { messages: JSON.stringify(messages) },
  });
}

/** Prompt systemowy sesji, wyrenderowany z recipe i zapisanych parametrów. */
export function systemPrompt(session: LoadedSession): string {
  const recipe = getRecipe(session.recipeKey);
  const params = resolveParams(recipe, session.params, { nsfwAllowed: false });
  return renderTemplate(recipe.instructions, params);
}

export function toChatMessages(messages: StoredMessage[]): ChatMessage[] {
  return messages.map(({ role, content }) => ({ role, content }));
}

export function sessionContext(system: string, messages: StoredMessage[]): ContextUsageView {
  const used = estimateConversationTokens([{ content: system }, ...messages]);
  const { limit, warn } = contextUsage(used, env().LOCAL_LLM_CONTEXT);
  return { used, limit, warn };
}

export function toSessionView(session: LoadedSession): SessionView {
  const recipe = getRecipe(session.recipeKey);
  return {
    id: session.id,
    mode: recipeKeyToMode[session.recipeKey],
    recipeTitle: recipe.title,
    activities: recipe.activities,
    messages: session.messages,
    draft: session.draft,
    recipeKey: session.recipeKey,
    context: sessionContext(systemPrompt(session), session.messages),
  };
}

export function countUserMessages(messages: StoredMessage[]): number {
  return messages.filter((m) => m.role === "user").length;
}
