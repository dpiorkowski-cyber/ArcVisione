import { z } from "zod";
import { intimacyLevelSchema, ratingAllowed, ratingForIntimacy } from "@/lib/cards/rating";
import { env } from "@/lib/env";
import { apiError, rejectForeignOrigin } from "@/lib/http/responses";
import { consumeRateLimit } from "@/lib/ratelimit";
import { recipeLanguageSchema } from "@/lib/recipes/languages";
import { getRecipe } from "@/lib/recipes/loader";
import { creatorModeSchema, modeToRecipeKey } from "@/lib/recipes/schema";
import { ensureOwner, ownerSubject } from "@/lib/sessions/access";
import { createSession, ownerMaxRating, type SourceCard } from "@/lib/sessions/store";
import { getVisibleCard } from "@/lib/cards/store";
import { getViewer } from "@/lib/viewer";

const bodySchema = z.object({
  mode: creatorModeSchema,
  params: z.object({
    concept: z.string().trim().max(6000).optional(),
    card: z.string().trim().max(30000).optional(),
    chat_language: recipeLanguageSchema.optional(),
    card_language: recipeLanguageSchema.optional(),
    nsfw: intimacyLevelSchema.optional(),
  }),
  /** First Message Builder: karta z "Moich kart" / galerii zamiast wklejonego opisu. */
  sourceCardId: z.string().min(1).max(64).optional(),
});

/** Tworzy sesję kreatora i zwraca jej id. Pierwszą odpowiedź modelu startuje klient. */
export async function POST(request: Request): Promise<Response> {
  const forbidden = rejectForeignOrigin(request);
  if (forbidden) return forbidden;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const { mode, sourceCardId } = parsed.data;
  const params = { ...parsed.data.params };

  // Karta źródłowa tylko przez visibility.ts: gość / bez 18+ nie wybierze karty NSFW,
  // nikt nie wybierze cudzej prywatnej. Niewidoczna = 404.
  let source: SourceCard | undefined;
  if (sourceCardId) {
    if (mode !== "first-message") return apiError("invalid_input", 400);
    const card = await getVisibleCard(await getViewer(), sourceCardId);
    if (!card) return apiError("not_found", 404);
    source = {
      id: card.id,
      name: card.name,
      description: card.description,
      tags: card.tags,
      imageKey: card.imageKey,
    };
    params.card = card.description.slice(0, 30000);
  }

  // Parametr z requirement: user_prompt (koncept albo karta) musi być wypełniony.
  const recipe = getRecipe(modeToRecipeKey[mode]);
  for (const p of recipe.parameters) {
    const value = params[p.key as keyof typeof params];
    if (p.requirement === "user_prompt" && !value) return apiError("invalid_input", 400);
  }

  // Kategoria ponad uprawnienia = 403 (formularz pokazuje ostrzeżenie i link do ustawień).
  // Uprawnienia wyłączone w trakcie sesji obniża dalej createSession / loadSession.
  const owner = await ensureOwner();
  if (params.nsfw && !ratingAllowed(ratingForIntimacy(params.nsfw), ownerMaxRating(owner))) {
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

  const id = await createSession(owner, mode, params, source);
  return Response.json({ id }, { status: 201 });
}
