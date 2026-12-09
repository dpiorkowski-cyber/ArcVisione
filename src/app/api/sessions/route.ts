import { z } from "zod";
import { intimacyLevelSchema, ratingAllowed, ratingForIntimacy } from "@/lib/cards/rating";
import { CARD_LIMITS } from "@/lib/cards/schema";
import { sceneHeaderStyleSchema, sceneVariantSchema } from "@/lib/cards/scene-header";
import { env } from "@/lib/env";
import { apiError, rejectForeignOrigin } from "@/lib/http/responses";
import { LOCAL_PROVIDER_REF } from "@/lib/llm/providers";
import { getConnection } from "@/lib/providers/store";
import { consumeRateLimit } from "@/lib/ratelimit";
import { recipeLanguageSchema } from "@/lib/recipes/languages";
import { ensureRuntimeConfig, getRecipe } from "@/lib/recipes/loader";
import {
  creatorModeSchema,
  isWorldMode,
  modeToRecipeKey,
  sourceCardModes,
} from "@/lib/recipes/schema";
import { ensureOwner, ownerSubject } from "@/lib/sessions/access";
import {
  createSession,
  connectionIsLocalLike,
  ownerMaxRating,
  type SourceCard,
  type StartLorebook,
} from "@/lib/sessions/store";
import { getVisibleLorebook } from "@/lib/lorebooks/store";
import { getVisibleCard } from "@/lib/cards/store";
import { getViewer } from "@/lib/viewer";

const bodySchema = z.object({
  mode: creatorModeSchema,
  params: z.object({
    concept: z.string().trim().max(6000).optional(),
    card: z.string().trim().max(30000).optional(),
    /** Modyfikator: First Message karty (idzie do modelu razem z Description). */
    first_message: z.string().trim().max(CARD_LIMITS.firstMessage).optional(),
    /** Modyfikator: co zmienić (opcjonalnie; bez tego model najpierw pyta). */
    request: z.string().trim().max(4000).optional(),
    chat_language: recipeLanguageSchema.optional(),
    card_language: recipeLanguageSchema.optional(),
    nsfw: intimacyLevelSchema.optional(),
    /** Small Card: najpierw max 3 pytania. */
    interview: z.enum(["on", "off"]).optional(),
    /** Znacznik sceny na początku First Message: modern / fantasy / off. */
    scene_header: sceneHeaderStyleSchema.optional(),
    /** Kreator świata: inspired (własne nazwy) albo fan (kanon cudzego świata). */
    world_mode: z.enum(["inspired", "fan"]).optional(),
  }),
  /**
   * Persona do startu (K12): scena karty źródłowej, do której persona ma pasować - 0 = First
   * Message, n = n-ty wariant startu (`alternate_greetings`). Tekst sceny bierze serwer z karty.
   */
  startScene: z.number().int().min(0).max(CARD_LIMITS.alternateGreetings).optional(),
  /** Kreator świata: lorebook startowy (tylko zalogowany, własny / edytowalny). */
  startLorebookId: z.string().min(1).max(64).optional(),
  /** Wariant znacznika sceny w szkicu: wartości modelu albo stałe (nie idzie do modelu). */
  sceneVariant: sceneVariantSchema.optional(),
  /** FM Builder / kompresor / modyfikator: karta z "Moich kart" / galerii zamiast wklejonego opisu. */
  sourceCardId: z.string().min(1).max(64).optional(),
  /**
   * Kompresor z wklejoną kartą: jej First Message. Nie idzie do modelu (kompresor nie skraca
   * First Message), tylko wprost do szkicu nowej karty Small.
   */
  firstMessage: z.string().trim().max(CARD_LIMITS.firstMessage).optional(),
  /** Model: "local" (domyślnie) albo id własnego połączenia (Faza 5; gość tylko local). */
  providerRef: z.string().min(1).max(64).optional(),
});

/** Tworzy sesję kreatora i zwraca jej id. Pierwszą odpowiedź modelu startuje klient. */
export async function POST(request: Request): Promise<Response> {
  const forbidden = rejectForeignOrigin(request);
  if (forbidden) return forbidden;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const { mode, sourceCardId } = parsed.data;
  const params = { ...parsed.data.params };
  // First Message do modelu tylko w modyfikatorze (renderer i tak podstawia wyłącznie
  // parametry zadeklarowane w recipe).
  const extra: Record<string, string | undefined> = {};
  if (mode !== "modify") {
    delete params.first_message;
    delete params.request;
  }
  if (!isWorldMode(mode)) delete params.world_mode;
  if (parsed.data.startLorebookId && !isWorldMode(mode)) return apiError("invalid_input", 400);

  // Karta źródłowa tylko przez visibility.ts: gość / bez 18+ nie wybierze karty NSFW,
  // nikt nie wybierze cudzej prywatnej. Niewidoczna = 404.
  let source: SourceCard | undefined;
  if (sourceCardId) {
    if (!sourceCardModes.has(mode)) return apiError("invalid_input", 400);
    const card = await getVisibleCard(await getViewer(), sourceCardId);
    if (!card) return apiError("not_found", 404);
    // Odchudzić można tylko kartę Big (Small Card już jest w formacie minimalnym).
    if (mode === "compress" && card.cardSize !== "BIG") return apiError("invalid_input", 400);
    source = {
      id: card.id,
      name: card.name,
      description: card.description,
      firstMessage: card.firstMessage,
      tags: card.tags,
      imageKey: card.imageKey,
      imagePrompt: card.imagePrompt ?? "",
      sceneHeaderModel: card.sceneHeaderModel,
      userPersona: card.userPersona,
    };
    // Kompresor dostaje tylko Description; First Message źródła trafia wprost do szkicu.
    // Modyfikator dostaje całą kartę (Description i First Message).
    params.card = card.description.slice(0, 30000);
    params.first_message = mode === "modify" ? card.firstMessage : undefined;
    if (parsed.data.startScene !== undefined) {
      if (mode !== "persona") return apiError("invalid_input", 400);
      const scenes = [card.firstMessage, ...card.alternateGreetings];
      const scene = scenes[parsed.data.startScene];
      if (!scene?.trim()) return apiError("invalid_input", 400);
      extra.start_scene = scene.slice(0, CARD_LIMITS.firstMessage);
    }
    if (mode === "modify") {
      // Modyfikator widzi całą kartę: także tagi i prompt obrazu.
      extra.tags = card.tags.join(", ") || undefined;
      extra.image_prompt = card.imagePrompt ?? undefined;
      // Propozycja persony usera zapisana w karcie (blok „User Persona” w CURRENT CARD).
      extra.user_persona = card.userPersona
        ? `Name: ${card.userPersona.name}\n${card.userPersona.description}`
        : undefined;
    }
  }

  // Parametr z requirement: user_prompt (koncept albo karta) musi być wypełniony.
  await ensureRuntimeConfig();
  const recipe = getRecipe(modeToRecipeKey[mode]);
  for (const p of recipe.parameters) {
    const value = params[p.key as keyof typeof params];
    if (p.requirement === "user_prompt" && !value) return apiError("invalid_input", 400);
  }

  // Model: gość tylko lokalny; cudze / nieistniejące połączenie = 404.
  const owner = await ensureOwner();
  const providerRef = parsed.data.providerRef ?? LOCAL_PROVIDER_REF;
  // Model lokalny albo serwer w tailnecie (M7): NSFW dozwolone.
  let localModel = true;
  if (providerRef !== LOCAL_PROVIDER_REF) {
    if (owner.kind !== "user") return apiError("not_found", 404);
    const connection = await getConnection(owner.userId, providerRef);
    if (!connection) return apiError("not_found", 404);
    localModel = connectionIsLocalLike(connection);
  }

  // Lorebook startowy: tylko taki, który właściciel sesji może edytować (zapis karty go
  // aktualizuje). Niewidoczny albo cudzy = 404.
  let startLorebook: StartLorebook | undefined;
  if (parsed.data.startLorebookId) {
    if (owner.kind !== "user") return apiError("not_found", 404);
    const book = await getVisibleLorebook(await getViewer(), parsed.data.startLorebookId);
    if (!book || !book.canEdit) return apiError("not_found", 404);
    startLorebook = {
      id: book.id,
      entries: book.entries.map((e) => ({
        id: e.id,
        fields: {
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
        },
        stExtra: e.stExtra,
        uncertain: e.uncertain,
      })),
    };
  }

  // Kategoria ponad uprawnienia = 403 (formularz pokazuje ostrzeżenie i link do ustawień).
  // NSFW tylko na modelu lokalnym. Uprawnienia wyłączone w trakcie sesji obniża dalej
  // createSession / loadSession.
  if (
    params.nsfw &&
    !ratingAllowed(ratingForIntimacy(params.nsfw), ownerMaxRating(owner, localModel))
  ) {
    return apiError("rating_not_allowed", 403);
  }

  // Limit sesji dziennie dotyczy gości; zalogowani (konta akceptowane przez admina) bez limitu.
  if (owner.kind === "guest") {
    const allowed = await consumeRateLimit(
      ownerSubject(owner),
      "session_start",
      env().GUEST_SESSIONS_PER_DAY,
    );
    if (!allowed) return apiError("rate_limited", 429);
  }

  const id = await createSession(owner, mode, { ...params, ...extra }, source, {
    firstMessage: mode === "compress" ? parsed.data.firstMessage : undefined,
    sceneVariant: parsed.data.sceneVariant,
    providerRef,
    startLorebook,
  });
  return Response.json({ id }, { status: 201 });
}
