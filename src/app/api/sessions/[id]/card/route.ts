import { z } from "zod";
import { artStyleSchema, cardRatingSchema, maxRating, ratingAllowed } from "@/lib/cards/rating";
import { recipeLanguageSchema } from "@/lib/recipes/languages";
import { isWorldRecipe, recipeCardSize } from "@/lib/recipes/schema";
import {
  sourceCardFacts,
  cardVisibilitySchema,
  getEditableCard,
  getVisibleCard,
  imageInUse,
  saveSessionCard,
  saveSessionToCard,
} from "@/lib/cards/store";
import { CARD_LIMITS, storedFieldsSchema } from "@/lib/cards/schema";
import { env } from "@/lib/env";
import { apiError } from "@/lib/http/responses";
import { imageStorage } from "@/lib/images/storage";
import { consumeRateLimit } from "@/lib/ratelimit";
import { ownerSubject, sessionFromRequest } from "@/lib/sessions/access";
import { lorebookErrorResponse } from "@/lib/lorebooks/http";
import { lorebookVisibilitySchema } from "@/lib/lorebooks/schema";
import {
  planWorldLorebook,
  writeWorldLorebook,
  type WorldLorebookPlan,
} from "@/lib/lorebooks/store";
import { getViewer } from "@/lib/viewer";

// Zapis karty z kreatora. Gość: zawsze PUBLIC i SAFE (wymuszone na serwerze),
// edycja przez GUEST_EDIT_HOURS z tej samej przeglądarki. Zalogowany: PUBLIC / PRIVATE,
// kategoria automatycznie z sesji (`nsfw`: off -> Safe, limited -> +18, on -> NSFW).
// Sesja zostaje zamknięta.
// First Message Builder / modyfikator na karcie źródłowej: własna edytowalna karta jest
// aktualizowana, cudza (także dla admina) zapisuje się jako fork (dziedziczy kategorię źródła; gość forkuje tylko SAFE).
// Kompresor (Odchudź kartę) NIGDY nie nadpisuje źródła: zawsze nowa karta Small (fork).
// Rozmiar: z recipe (minimal / compressor = SMALL), FM Builder dziedziczy rozmiar źródła.
// Kreator świata (K9, D11a): tylko zalogowany; karta WORLD, a wpisy ze szkicu NA SERWERZE
// (nie z żądania) trafiają w tej samej transakcji do lorebooka karty - startowego albo nowego.

const bodySchema = z.object({
  card: storedFieldsSchema,
  visibility: cardVisibilitySchema.default("PUBLIC"),
  /** Potwierdzenie zapisu w kategorii obniżonej w trakcie sesji (uprawnienia wyłączone). */
  confirmDowngrade: z.boolean().default(false),
  /**
   * Kategoria wybrana przy zapisie (decyzja autora: każda w uprawnieniach właściciela).
   * Brak = kategoria sesji. Ponad uprawnienia = 403 rating_not_allowed.
   */
  rating: cardRatingSchema.optional(),
  /** Styl grafiki wybrany przy zapisie; brak = styl karty źródłowej albo nie określono. */
  artStyle: artStyleSchema.nullable().optional(),
  /**
   * FM Builder na karcie źródłowej (M5): `replace` = nowy First Message zastępuje stary,
   * `variant` = stary zostaje, nowy dopisany do `alternate_greetings` (własna karta: ta karta,
   * cudza: fork z First Message źródła). Inne tryby ignorują.
   */
  firstMessageAs: z.enum(["replace", "variant"]).default("replace"),
});

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/sessions/[id]/card">,
): Promise<Response> {
  const { id } = await params;
  const result = await sessionFromRequest(request, id);
  if ("error" in result) return result.error;
  const { session, owner } = result;
  // Kreator persony nie tworzy kart (persona zapisuje się w „Moich personach”).
  if (session.recipeKey === "persona") return apiError("invalid_input", 400);
  const world = isWorldRecipe(session.recipeKey);
  if (world && owner.kind !== "user") return apiError("unauthorized", 401);

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const { visibility, confirmDowngrade, artStyle } = parsed.data;
  let card = parsed.data.card;
  if (!card.name.trim() || !card.description.trim()) return apiError("invalid_input", 400);
  const chosenRating = parsed.data.rating ?? session.rating;
  if (owner.kind === "user" && !ratingAllowed(chosenRating, session.maxRating)) {
    return apiError("rating_not_allowed", 403);
  }

  // Uprawnienia wyłączone w trakcie sesji (np. NSFW): karta zapisze się w niższej kategorii,
  // ale tylko po jawnym potwierdzeniu - ostrzeżenie w UI może być nieaktualne (widok kreatora
  // przywrócony bez odświeżenia). 409 niesie kategorie, żeby UI pokazał ostrzeżenie.
  if (!ratingAllowed(session.requestedRating, session.rating) && !confirmDowngrade) {
    return Response.json(
      {
        error: "rating_downgraded",
        rating: session.rating,
        requestedRating: session.requestedRating,
      },
      { status: 409 },
    );
  }

  const sourceId = session.draft.sourceCardId;
  // FM Builder „Dodaj jako wariant”: First Message i warianty karty źródłowej (widocznej -
  // visibility.ts) + nowy First Message jako ostatni wariant; znacznik sceny źródła zostaje.
  if (
    parsed.data.firstMessageAs === "variant" &&
    session.recipeKey === "first-message" &&
    sourceId
  ) {
    const source = await getVisibleCard(await getViewer(), sourceId);
    if (!source) return apiError("not_found", 404);
    const greetings = [...source.alternateGreetings, card.firstMessage].filter((g) => g.trim());
    if (greetings.length > CARD_LIMITS.alternateGreetings) {
      return apiError("greetings_full", 409);
    }
    card = {
      ...card,
      firstMessage: source.firstMessage,
      alternateGreetings: greetings,
      sceneHeaderModel: undefined,
    };
  }
  if (sourceId && session.recipeKey !== "compressor") {
    // Tylko karta autora sesji: admin może edytować każdą kartę (narzędzia właściciela),
    // ale kreator na cudzej karcie zawsze tworzy fork, także dla admina.
    const editable = await getEditableCard(await getViewer(), sourceId);
    if (editable?.isAuthor) {
      // FM Builder: pusty prompt obrazu w szkicu nie kasuje promptu istniejącej karty.
      const imagePrompt = card.imagePrompt?.trim() ? card.imagePrompt : undefined;
      // Obraz zmieniony w kreatorze (upload do szkicu) trafia do karty; stary jest usuwany,
      // gdy nic go już nie używa.
      const previous = await saveSessionToCard(
        session.id,
        editable.id,
        { ...card, imagePrompt },
        session.draft.imageKey,
      );
      if (previous && !(await imageInUse(previous, editable.id))) {
        await imageStorage().delete(previous);
      }
      return Response.json({ id: editable.id }, { status: 200 });
    }
  }
  const source = sourceId ? await sourceCardFacts(sourceId) : null;
  if (source && source.rating !== "SAFE" && owner.kind === "guest") {
    return apiError("not_found", 404);
  }

  // Fork nigdy nie ma łagodniejszej kategorii niż źródło.
  const cardRating = maxRating(chosenRating, source?.rating ?? "SAFE");
  let lorebookPlan: WorldLorebookPlan = { kind: "none" };
  if (world) {
    const planned = await planWorldLorebook(await getViewer(), {
      baseLorebookId: session.draft.lorebook.baseLorebookId,
      cardName: card.name,
      cardRating,
      visibility: lorebookVisibilitySchema.catch("PRIVATE").parse(visibility),
      entries: session.draft.lorebook.entries,
    });
    if (!planned.ok) return lorebookErrorResponse(planned.error);
    lorebookPlan = planned.value;
  }

  const config = env();
  if (owner.kind === "guest") {
    const allowed = await consumeRateLimit(
      ownerSubject(owner),
      "card_save",
      config.GUEST_CARD_SAVES_PER_DAY,
    );
    if (!allowed) return apiError("rate_limited", 429);
  }

  const cardId = await saveSessionCard(
    {
      sessionId: session.id,
      imageKey: session.draft.imageKey,
      recipeKey: session.recipeKey,
      recipeVersion: session.recipeVersion,
      forkedFromId: sourceId,
      cardSize: recipeCardSize(session.recipeKey) ?? source?.cardSize ?? "BIG",
      // Język karty = język treści z formularza startowego (card_language), inaczej źródła.
      language:
        recipeLanguageSchema.safeParse(session.params.card_language).data ??
        source?.language ??
        null,
      artStyle: artStyle !== undefined ? artStyle : (source?.artStyle ?? null),
      ...(world
        ? {
            kind: "WORLD" as const,
            onCreated: (tx, cardId) => writeWorldLorebook(tx, cardId, lorebookPlan),
          }
        : {}),
      owner:
        owner.kind === "guest"
          ? { kind: "guest", guestId: owner.guestId, editHours: config.GUEST_EDIT_HOURS }
          : {
              kind: "user",
              userId: owner.userId,
              visibility,
              rating: cardRating,
            },
    },
    card,
  );
  return Response.json({ id: cardId }, { status: 201 });
}
