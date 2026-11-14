import { z } from "zod";
import { extractName } from "@/lib/cards/parser";
import { minRating, ratingForIntimacy, type CardRating } from "@/lib/cards/rating";
import { currentSceneVariant, type SceneVariant } from "@/lib/cards/scene-header";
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

// Sesje kreatora (CreatorSession). Dostęp tylko dla właściciela (guest_id albo userId).
// Wiadomość system nie jest zapisywana: renderuje się ją z recipe i zapisanych parametrów.

const paramsSchema = z.record(z.string(), z.string());

const recipeKeyToMode: Record<RecipeKey, CreatorMode> = {
  builder: "full",
  quick: "quick",
  minimal: "small",
  "first-message": "first-message",
  compressor: "compress",
  modifier: "modify",
};

export interface LoadedSession {
  id: string;
  recipeKey: RecipeKey;
  recipeVersion: string;
  params: Record<string, string>;
  messages: StoredMessage[];
  draft: CardDraft;
  /**
   * Kategoria sesji (= kategoria zapisanej karty): parametr `nsfw` (off / limited / on)
   * przycięty do bieżących uprawnień właściciela i dostawcy modelu. Gość: zawsze SAFE.
   */
  rating: CardRating;
  /** Kategoria wybrana na starcie sesji (przed przycięciem do bieżących uprawnień). */
  requestedRating: CardRating;
  /** Najostrzejsza kategoria, jaką właściciel może teraz zapisać (wybór przy zapisie). */
  maxRating: CardRating;
  ownerKind: Owner["kind"];
}

/**
 * Właściciel sesji. `adultAllowed` = zalogowany z włączonym +18, `nsfwAllowed` = +18 i NSFW
 * (ARCHITECTURE.md 5.1, Faza 4.1); liczone przy każdym żądaniu, więc wyłączenie działa od razu
 * także w trwającej sesji.
 */
export type Owner =
  | { kind: "guest"; guestId: string }
  | { kind: "user"; userId: string; adultAllowed: boolean; nsfwAllowed: boolean };

export function ownerWhere(owner: Owner): { guestId: string } | { userId: string } {
  return owner.kind === "user" ? { userId: owner.userId } : { guestId: owner.guestId };
}

/** Dostawca modelu sesji; do Fazy 5 zawsze lokalny (Lemonade). */
const LOCAL_PROVIDER = "local";

/**
 * Najostrzejsza kategoria, jaką właściciel może tworzyć. NSFW wyłącznie na modelu lokalnym,
 * +18 (bez dosłownych opisów) także na publicznych.
 */
export function ownerMaxRating(owner: Owner, providerRef = LOCAL_PROVIDER): CardRating {
  if (owner.kind !== "user" || !owner.adultAllowed) return "SAFE";
  return owner.nsfwAllowed && providerRef === LOCAL_PROVIDER ? "NSFW" : "ADULT";
}

/** Karta źródłowa (FM Builder, kompresor, modyfikator; już sprawdzona przez visibility.ts). */
export interface SourceCard {
  id: string;
  name: string;
  description: string;
  firstMessage: string;
  tags: string[];
  imageKey: string | null;
  imagePrompt?: string;
  /** Znacznik sceny od modelu (przełącznik model / stałe). */
  sceneHeaderModel?: string | null;
}

export async function createSession(
  owner: Owner,
  mode: CreatorMode,
  input: Record<string, string | undefined>,
  source?: SourceCard,
  extra: {
    /** Kompresor z wklejoną kartą: jej First Message (nie idzie do modelu, tylko do szkicu). */
    firstMessage?: string;
    /** Początkowy wariant znacznika sceny (model / stałe wartości). */
    sceneVariant?: SceneVariant;
  } = {},
): Promise<string> {
  const recipeKey = modeToRecipeKey[mode];
  const recipe = getRecipe(recipeKey);
  // Gość i użytkownik bez +18: nsfw wymuszone na off, +18 bez NSFW: najwyżej limited.
  const rendered = renderRecipe(recipe, input, { maxRating: ownerMaxRating(owner) });
  const messages: StoredMessage[] = [
    { role: "user", content: rendered.firstUserMessage, createdAt: new Date().toISOString() },
  ];

  // First Message Builder: wklejony Description od razu trafia do szkicu karty.
  // Kompresor: Description przyjdzie od modelu (odchudzony), więc szkic go nie dostaje.
  // First Message nigdy nie jest skracany: szkic dostaje oryginał (źródła albo wklejony).
  // Modyfikator: szkic = cała karta (Description i First Message), model zmienia ją po zgodzie
  // użytkownika, a parser podmienia tylko pola, które model oddał w blokach.
  const compress = recipeKey === "compressor";
  const modify = recipeKey === "modifier";
  const draft = emptyDraft();
  if (extra.sceneVariant) draft.scene.variant = extra.sceneVariant;
  const pastedCard = rendered.params.card;
  if (pastedCard) {
    if (!compress) draft.description = pastedCard;
    draft.name = extractName(pastedCard) ?? "";
  }
  if (compress && extra.firstMessage) draft.firstMessage = extra.firstMessage;
  if (modify && input.first_message?.trim()) draft.firstMessage = input.first_message.trim();
  if (source) {
    draft.sourceCardId = source.id;
    draft.name = source.name;
    draft.tags = source.tags;
    draft.imageKey = source.imageKey;
    if (compress || modify) {
      draft.firstMessage = source.firstMessage;
      // Znacznik sceny źródła: wersja modelu i wariant obecny w tekście przechodzą do szkicu.
      draft.scene.model = source.sceneHeaderModel ?? null;
      if (currentSceneVariant(source.firstMessage, draft.scene.model) === "fixed") {
        draft.scene.variant = "fixed";
      }
    }
    if (modify) {
      draft.description = source.description;
      draft.imagePrompt = source.imagePrompt ?? "";
    }
  }

  const row = await db.creatorSession.create({
    data: {
      ...ownerWhere(owner),
      recipeKey,
      recipeVersion: recipe.version,
      params: JSON.stringify(rendered.params),
      providerRef: LOCAL_PROVIDER,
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
    where: { id, ...ownerWhere(owner), status: "ACTIVE" },
  });
  if (!row) return null;
  const params = paramsSchema.parse(JSON.parse(row.params));
  return {
    id: row.id,
    recipeKey: recipeKeySchema.parse(row.recipeKey),
    recipeVersion: row.recipeVersion,
    params,
    messages: storedMessagesSchema.parse(JSON.parse(row.messages)),
    draft: parseDraft(row.draft),
    rating: params.nsfw
      ? minRating(ratingForIntimacy(params.nsfw), ownerMaxRating(owner, row.providerRef))
      : "SAFE",
    requestedRating: ratingForIntimacy(params.nsfw),
    maxRating: ownerMaxRating(owner, row.providerRef),
    ownerKind: owner.kind,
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

/** Czy właściciel ma sesję, której szkic używa danego obrazu (kontrola dostępu do obrazów). */
export async function ownsImage(owner: Owner, imageKey: string): Promise<boolean> {
  const count = await db.creatorSession.count({
    where: { ...ownerWhere(owner), draft: { contains: `"imageKey":"${imageKey}"` } },
  });
  return count > 0;
}

/** Karta utworzona z zakończonej sesji (do przekierowania ze starego linku kreatora). */
export async function finishedSessionCardId(id: string, owner: Owner): Promise<string | null> {
  const row = await db.creatorSession.findFirst({
    where: { id, ...ownerWhere(owner), status: "FINISHED" },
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
  const params = resolveParams(recipe, session.params, { maxRating: session.rating });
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
    rating: session.rating,
    requestedRating: session.requestedRating,
    maxRating: session.maxRating,
    ownerKind: session.ownerKind,
    context: sessionContext(systemPrompt(session), session.messages),
  };
}

export function countUserMessages(messages: StoredMessage[]): number {
  return messages.filter((m) => m.role === "user").length;
}
