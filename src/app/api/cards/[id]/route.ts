import { z } from "zod";
import { artStyleSchema, cardRatingSchema } from "@/lib/cards/rating";
import {
  cardVisibilitySchema,
  getEditableCard,
  softDeleteCard,
  updateCard,
  updateCardSettings,
} from "@/lib/cards/store";
import { storedFieldsSchema } from "@/lib/cards/schema";
import { cardRatingFitsLorebook } from "@/lib/lorebooks/store";
import { recipeLanguageSchema } from "@/lib/recipes/languages";
import { apiError, rejectForeignOrigin } from "@/lib/http/responses";
import { getViewer } from "@/lib/viewer";

// Edycja i usunięcie karty. Uprawnienia wyłącznie z visibility.ts (canEditCard):
// gość tylko z tej samej przeglądarki i przed upływem guestEditUntil.
// Widoczność i kategoria: cardSettingsPermissions (zalogowany autor w granicach swoich
// uprawnień / admin). Kategoria ponad uprawnienia = 403 rating_not_allowed.
// Styl grafiki i język: każdy, kto może edytować kartę.

const bodySchema = z
  .object({
    card: storedFieldsSchema.optional(),
    visibility: cardVisibilitySchema.optional(),
    rating: cardRatingSchema.optional(),
    artStyle: artStyleSchema.nullable().optional(),
    language: recipeLanguageSchema.nullable().optional(),
  })
  .refine(
    (b) =>
      b.card || b.visibility || b.rating || b.artStyle !== undefined || b.language !== undefined,
  );

export async function PATCH(
  request: Request,
  { params }: RouteContext<"/api/cards/[id]">,
): Promise<Response> {
  const forbidden = rejectForeignOrigin(request);
  if (forbidden) return forbidden;
  const { id } = await params;

  const card = await getEditableCard(await getViewer(), id);
  if (!card) return apiError("not_found", 404);

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const { card: fields, visibility, rating, artStyle, language } = parsed.data;
  if (fields && (!fields.name.trim() || !fields.description.trim())) {
    return apiError("invalid_input", 400);
  }
  if (visibility && !card.canChange.visibility) return apiError("not_found", 404);
  if (rating && rating !== card.rating && !card.canChange.rating.includes(rating)) {
    return card.canChange.rating.length > 0
      ? apiError("rating_not_allowed", 403)
      : apiError("not_found", 404);
  }
  // Open World (D2c): karta nie zejdzie poniżej kategorii swojego lorebooka.
  if (rating && rating !== card.rating && !(await cardRatingFitsLorebook(id, rating))) {
    return apiError("rating_not_allowed", 403);
  }

  if (fields) await updateCard(id, fields, card.kind);
  if (visibility || rating || artStyle !== undefined || language !== undefined) {
    await updateCardSettings(id, { visibility, rating, artStyle, language });
  }
  return new Response(null, { status: 204 });
}

export async function DELETE(
  request: Request,
  { params }: RouteContext<"/api/cards/[id]">,
): Promise<Response> {
  const forbidden = rejectForeignOrigin(request);
  if (forbidden) return forbidden;
  const { id } = await params;

  const card = await getEditableCard(await getViewer(), id);
  if (!card) return apiError("not_found", 404);

  await softDeleteCard(id);
  return new Response(null, { status: 204 });
}
