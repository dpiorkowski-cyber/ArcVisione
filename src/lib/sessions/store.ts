import { z } from "zod";
import { expectedSections } from "@/lib/cards/expected-sections";
import { extractName } from "@/lib/cards/parser";
import { compactReply } from "@/lib/cards/reply-blocks";
import {
  minRating,
  ratingForIntimacy,
  type CardRating,
  type IntimacyLevel,
} from "@/lib/cards/rating";
import { currentSceneVariant, type SceneVariant } from "@/lib/cards/scene-header";
import {
  cardDraftSchema,
  emptyDraft,
  hasPersona,
  type CardDraft,
  type DraftLorebook,
  type UserPersona,
} from "@/lib/cards/schema";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { ChatMessage } from "@/lib/llm/gateway";
import { LOCAL_PROVIDER_REF } from "@/lib/llm/providers";
import { contextUsage, estimateConversationTokens } from "@/lib/llm/tokens";
import type { EntryFields } from "@/lib/lorebooks/schema";
import { worldStateText } from "@/lib/lorebooks/world-state";
import { namePoolText } from "@/lib/names/pool";
import { getConnection } from "@/lib/providers/store";
import type { ConnectionView } from "@/lib/providers/types";
import { ensureRuntimeConfig, getRecipe } from "@/lib/recipes/loader";
import { renderRecipe, renderTemplate, resolveParams } from "@/lib/recipes/render";
import {
  isWorldRecipe,
  modeToRecipeKey,
  recipeKeySchema,
  type CreatorMode,
  type RecipeKey,
} from "@/lib/recipes/schema";
import {
  storedMessagesSchema,
  type ContextUsageView,
  type SessionProviderView,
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
  persona: "persona",
  world: "world",
  "world-quick": "world-quick",
  // Generator nie tworzy sesji kreatora; wpis tylko dla kompletności typu.
  "lorebook-generator": "world",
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
  /** "local" albo id własnego połączenia (Faza 5). */
  providerRef: string;
  provider: SessionProviderView;
  /** Okno kontekstu modelu sesji (ostrzeżenie o zapełnieniu). */
  contextLimit: number;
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

/** Dostawca modelu: "local" (Lemonade) albo id własnego połączenia (Faza 5). */
const LOCAL_PROVIDER = LOCAL_PROVIDER_REF;

/**
 * Najostrzejsza kategoria, jaką właściciel może tworzyć. NSFW wyłącznie na modelu lokalnym
 * (Lemonade albo serwer w tailnecie, M7), +18 (bez dosłownych opisów) także na publicznych.
 * `localModel` liczy `providerIsLocalLike` (albo `connectionIsLocalLike`).
 */
export function ownerMaxRating(owner: Owner, localModel = true): CardRating {
  if (owner.kind !== "user" || !owner.adultAllowed) return "SAFE";
  return owner.nsfwAllowed && localModel ? "NSFW" : "ADULT";
}

/** Połączenie (widok bez klucza) traktowane jak model lokalny: serwer w tailnecie. */
export function connectionIsLocalLike(connection: Pick<ConnectionView, "type"> | null): boolean {
  return connection?.type === "TAILNET";
}

/**
 * Ref dostawcy -> czy to model lokalny (Lemonade) albo serwer w tailnecie właściciela.
 * Nieistniejące / cudze połączenie = nie (kategoria jak dla publicznego).
 */
export async function providerIsLocalLike(owner: Owner, providerRef: string): Promise<boolean> {
  if (providerRef === LOCAL_PROVIDER) return true;
  if (owner.kind !== "user") return false;
  return connectionIsLocalLike(await getConnection(owner.userId, providerRef));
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
  /** Propozycja persony usera zapisana w karcie (modyfikator ją przenosi do szkicu). */
  userPersona?: UserPersona | null;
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
    /** "local" albo id własnego połączenia (sprawdzone przez wołającego). */
    providerRef?: string;
    /** Kreator świata: lorebook startowy (własny, `canEdit` sprawdzone przez wołającego). */
    startLorebook?: StartLorebook;
  } = {},
): Promise<string> {
  await ensureRuntimeConfig();
  const recipeKey = modeToRecipeKey[mode];
  const recipe = getRecipe(recipeKey);
  // Kreator świata: stan świata (parametr `world_state`) wypełnia wyłącznie aplikacja.
  let worldLorebook: DraftLorebook | null = null;
  if (isWorldRecipe(recipeKey)) {
    worldLorebook = startLorebookDraft(extra.startLorebook);
    input = { ...input, world_state: worldStateText({ ...emptyDraft(), lorebook: worldLorebook }) };
  } else {
    input = { ...input, world_state: undefined };
  }
  // Pula imion (`name_pool`) losowana przez serwer raz na sesję; wartość od klienta nadpisana.
  // Zapis w `params` = ta sama pula przez całą sesję (recipe bez parametru jej nie dostaje).
  input = { ...input, name_pool: namePoolText() };
  // Gość i użytkownik bez +18: nsfw wymuszone na off, +18 bez NSFW: najwyżej limited.
  const providerRef = extra.providerRef ?? LOCAL_PROVIDER;
  const rendered = renderRecipe(recipe, input, {
    maxRating: ownerMaxRating(owner, await providerIsLocalLike(owner, providerRef)),
  });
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
  if (worldLorebook) draft.lorebook = worldLorebook;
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
      if (source.userPersona) draft.userPersona = source.userPersona;
    }
  }

  const row = await db.creatorSession.create({
    data: {
      ...ownerWhere(owner),
      recipeKey,
      recipeVersion: recipe.version,
      params: JSON.stringify(rendered.params),
      providerRef,
      messages: JSON.stringify(messages),
      draft: JSON.stringify(draft),
      status: "ACTIVE",
    },
    select: { id: true },
  });
  return row.id;
}

/** Lorebook startowy kreatora świata (wpisy z bazy). */
export interface StartLorebook {
  id: string;
  entries: {
    id: string;
    fields: EntryFields;
    stExtra: Record<string, unknown>;
    uncertain: boolean;
  }[];
}

/**
 * Wpisy lorebooka startowego w szkicu: oznaczone jako edytowane (model ich nie nadpisuje,
 * jego wersja trafia do `pending`), z `entryId` do aktualizacji przy zapisie.
 */
function startLorebookDraft(start: StartLorebook | undefined): DraftLorebook {
  if (!start) return { entries: [], baseLorebookId: null };
  return {
    baseLorebookId: start.id,
    entries: start.entries.map((e, i) => ({
      key: `s${i}-${e.id.slice(-8)}`,
      entryId: e.id,
      fields: e.fields,
      stExtra: e.stExtra,
      edited: true,
      pending: null,
      uncertain: e.uncertain,
    })),
  };
}

export async function loadSession(id: string, owner: Owner): Promise<LoadedSession | null> {
  // Recipe i ustawienia modelu z panelu admina (getRecipe / env są synchroniczne).
  await ensureRuntimeConfig();
  const row = await db.creatorSession.findFirst({
    where: { id, ...ownerWhere(owner), status: "ACTIVE" },
  });
  if (!row) return null;
  const params = paramsSchema.parse(JSON.parse(row.params));
  const { provider, contextLimit, localLike } = await sessionProvider(owner, row.providerRef);
  const maxRating = ownerMaxRating(owner, localLike);
  return {
    id: row.id,
    recipeKey: recipeKeySchema.parse(row.recipeKey),
    recipeVersion: row.recipeVersion,
    params,
    messages: storedMessagesSchema.parse(JSON.parse(row.messages)),
    draft: parseDraft(row.draft),
    rating: params.nsfw ? minRating(ratingForIntimacy(params.nsfw), maxRating) : "SAFE",
    requestedRating: ratingForIntimacy(params.nsfw),
    maxRating,
    ownerKind: owner.kind,
    providerRef: row.providerRef,
    provider,
    contextLimit,
  };
}

/** Model sesji do UI i okno kontekstu. Połączenie tylko właściciela (bez klucza). */
async function sessionProvider(
  owner: Owner,
  providerRef: string,
): Promise<{ provider: SessionProviderView; contextLimit: number; localLike: boolean }> {
  const config = env();
  if (providerRef === LOCAL_PROVIDER) {
    return {
      provider: { kind: "local" },
      contextLimit: config.LOCAL_LLM_CONTEXT,
      localLike: true,
    };
  }
  const connection = owner.kind === "user" ? await getConnection(owner.userId, providerRef) : null;
  if (!connection)
    return {
      provider: { kind: "missing" },
      contextLimit: config.PUBLIC_LLM_CONTEXT,
      localLike: false,
    };
  const localLike = connectionIsLocalLike(connection);
  return {
    localLike,
    provider: {
      kind: "public",
      id: connection.id,
      label: connection.label,
      model: connection.model,
    },
    // Serwer w tailnecie bez podanego okna: jak Lemonade (lokalny model autora).
    contextLimit:
      connection.contextLength ??
      (localLike ? config.LOCAL_LLM_CONTEXT : config.PUBLIC_LLM_CONTEXT),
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

/**
 * Czy pierwsza wiadomość dla modelu ma już bieżący szkic (`toModelMessages`: modyfikator i
 * kreatory świata). Inne kreatory przy kompresji kontekstu dostają szkic dopisany (M6).
 */
export function modelSeesCurrentDraft(recipeKey: LoadedSession["recipeKey"]): boolean {
  return recipeKey === "modifier" || isWorldRecipe(recipeKey);
}

export function toChatMessages(messages: StoredMessage[]): ChatMessage[] {
  return messages.map(({ role, content }) => ({ role, content }));
}

/**
 * Rozmowa wysyłana do modelu. Modyfikator: pierwsza wiadomość renderowana od nowa z BIEŻĄCYM
 * szkicem (karta po wszystkich wprowadzonych zmianach i ręcznych poprawkach), a bloki z
 * dawnych odpowiedzi zastąpione notką - model nie widzi starych wersji pól, które myliły go
 * przy kolejnych rundach zmian, a historia zajmuje dużo mniej okna kontekstu.
 */
export function toModelMessages(session: LoadedSession, messages: StoredMessage[]): ChatMessage[] {
  const chat = toChatMessages(messages);
  if (isWorldRecipe(session.recipeKey) && chat[0]?.role === "user")
    return worldModelMessages(session, chat);
  if (session.recipeKey !== "modifier" || chat[0]?.role !== "user") return chat;
  const recipe = getRecipe("modifier");
  const draft = session.draft;
  const params = resolveParams(
    recipe,
    {
      ...session.params,
      card: draft.description || session.params.card,
      first_message: draft.firstMessage,
      tags: draft.tags.join(", "),
      image_prompt: draft.imagePrompt,
      user_persona: hasPersona(draft.userPersona)
        ? `Name: ${draft.userPersona.name}\n${draft.userPersona.description}`
        : "",
    },
    { maxRating: session.rating },
  );
  return chat.map((m, i) =>
    i === 0
      ? { role: "user", content: renderTemplate(recipe.prompt, params) }
      : m.role === "assistant"
        ? { ...m, content: compactReply(m.content) }
        : m,
  );
}

/**
 * Kreator świata (K9): jak modyfikator - pierwsza wiadomość z BIEŻĄCYM stanem świata (szkic po
 * ręcznych poprawkach; pełne wpisy tylko te, o których mowa w ostatniej wiadomości użytkownika),
 * a bloki ze starych odpowiedzi usunięte (`compactReply`). Ostatnia odpowiedź modelu zostaje w
 * całości: świeży wzór formatu z prawdziwymi blokami (bez niego model pisał prozę albo notki
 * zamiast bloków).
 */
function worldModelMessages(session: LoadedSession, chat: ChatMessage[]): ChatMessage[] {
  const recipe = getRecipe(session.recipeKey);
  const lastAssistant = chat.findLastIndex((m) => m.role === "assistant");
  const lastUser = chat.length > 1 ? (chat.findLast((m) => m.role === "user")?.content ?? "") : "";
  const params = resolveParams(
    recipe,
    { ...session.params, world_state: worldStateText(session.draft, lastUser) },
    { maxRating: session.rating },
  );
  return chat.map((m, i) =>
    i === 0
      ? { role: "user", content: renderTemplate(recipe.prompt, params) }
      : m.role === "assistant" && i !== lastAssistant
        ? { ...m, content: compactReply(m.content) }
        : m,
  );
}

export function sessionContext(
  system: string,
  messages: StoredMessage[],
  contextLimit: number,
): ContextUsageView {
  const used = estimateConversationTokens([{ content: system }, ...messages]);
  const { limit, warn } = contextUsage(used, contextLimit);
  return { used, limit, warn };
}

export function toSessionView(session: LoadedSession): SessionView {
  const recipe = getRecipe(session.recipeKey);
  return {
    id: session.id,
    mode: recipeKeyToMode[session.recipeKey],
    recipeTitle: recipe.title,
    activities: recipe.activities,
    // Wszystkie sekcje (także Intimacy): kategoria może się zmienić w trakcie sesji, więc
    // kreator filtruje `intimacyOnly` według bieżącej kategorii.
    descriptionSections: expectedSections(recipe.instructions, { intimacy: true }),
    messages: session.messages,
    draft: session.draft,
    recipeKey: session.recipeKey,
    rating: session.rating,
    requestedRating: session.requestedRating,
    maxRating: session.maxRating,
    ownerKind: session.ownerKind,
    provider: session.provider,
    context: sessionContext(systemPrompt(session), session.messages, session.contextLimit),
  };
}

export function countUserMessages(messages: StoredMessage[]): number {
  return messages.filter((m) => m.role === "user").length;
}

/**
 * Zmiana kategorii w trakcie sesji (prośba autora 2026-11-22): parametr `nsfw` recipe, więc
 * model dostaje nowy poziom Intimacy od następnej wiadomości. Uprawnienia (`ratingAllowed`
 * względem `maxRating`) sprawdza wołający.
 */
export async function setSessionIntimacy(
  session: LoadedSession,
  level: IntimacyLevel,
): Promise<void> {
  await db.creatorSession.update({
    where: { id: session.id },
    data: { params: JSON.stringify({ ...session.params, nsfw: level }) },
  });
}

/** Zmiana modelu trwającej sesji (Faza 5, fallback). Ref sprawdzony przez wołającego. */
export async function setSessionProvider(id: string, providerRef: string): Promise<void> {
  await db.creatorSession.update({ where: { id }, data: { providerRef } });
}
