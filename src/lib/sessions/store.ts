import { z } from "zod";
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

  const row = await db.creatorSession.create({
    data: {
      guestId: owner.guestId,
      recipeKey,
      recipeVersion: recipe.version,
      params: JSON.stringify(rendered.params),
      providerRef: "local",
      messages: JSON.stringify(messages),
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
  };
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
    context: sessionContext(systemPrompt(session), session.messages),
  };
}

export function countUserMessages(messages: StoredMessage[]): number {
  return messages.filter((m) => m.role === "user").length;
}
