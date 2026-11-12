import { z } from "zod";
import { env } from "@/lib/env";
import { apiError, rejectForeignOrigin } from "@/lib/http/responses";
import { consumeRateLimit } from "@/lib/ratelimit";
import { recipeLanguageSchema } from "@/lib/recipes/languages";
import { getRecipe } from "@/lib/recipes/loader";
import { creatorModeSchema, modeToRecipeKey } from "@/lib/recipes/schema";
import { ensureOwner, ownerSubject } from "@/lib/sessions/access";
import { createSession } from "@/lib/sessions/store";

const bodySchema = z.object({
  mode: creatorModeSchema,
  params: z.object({
    concept: z.string().trim().max(6000).optional(),
    card: z.string().trim().max(30000).optional(),
    chat_language: recipeLanguageSchema.optional(),
    card_language: recipeLanguageSchema.optional(),
    nsfw: z.enum(["on", "off"]).optional(),
  }),
});

/** Tworzy sesję kreatora i zwraca jej id. Pierwszą odpowiedź modelu startuje klient. */
export async function POST(request: Request): Promise<Response> {
  const forbidden = rejectForeignOrigin(request);
  if (forbidden) return forbidden;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const { mode, params } = parsed.data;

  // Parametr z requirement: user_prompt (koncept albo karta) musi być wypełniony.
  const recipe = getRecipe(modeToRecipeKey[mode]);
  for (const p of recipe.parameters) {
    const value = params[p.key as keyof typeof params];
    if (p.requirement === "user_prompt" && !value) return apiError("invalid_input", 400);
  }

  // Limit sesji dziennie dotyczy gości; zalogowani (konta akceptowane przez admina) bez limitu.
  const owner = await ensureOwner();
  if (owner.kind === "guest") {
    const allowed = await consumeRateLimit(
      ownerSubject(owner),
      "session_start",
      env().GUEST_SESSIONS_PER_DAY,
    );
    if (!allowed) return apiError("rate_limited", 429);
  }

  // nsfw=on od gościa / bez 18+ jest wymuszane na off w createSession (renderRecipe).
  const id = await createSession(owner, mode, params);
  return Response.json({ id }, { status: 201 });
}
