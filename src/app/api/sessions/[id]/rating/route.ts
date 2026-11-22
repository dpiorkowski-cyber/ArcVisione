import { z } from "zod";
import { cardRatingSchema, intimacyForRating, ratingAllowed } from "@/lib/cards/rating";
import { apiError } from "@/lib/http/responses";
import { sessionFromRequest } from "@/lib/sessions/access";
import { loadSession, setSessionIntimacy } from "@/lib/sessions/store";

// Bieżąca kategoria sesji (Faza 4.1): po powrocie z ustawień konta (nowa karta przeglądarki)
// kreator odpytuje ją, żeby pokazać ostrzeżenie o obniżonej kategorii bez przeładowania
// rozmowy. Tylko odczyt, więc bez kontroli Origin; dostęp jak do całej sesji (właściciel).

export async function GET(
  request: Request,
  { params }: RouteContext<"/api/sessions/[id]/rating">,
): Promise<Response> {
  const { id } = await params;
  const result = await sessionFromRequest(request, id, { checkOrigin: false });
  if ("error" in result) return result.error;
  const { rating, requestedRating, maxRating } = result.session;
  return Response.json({ rating, requestedRating, maxRating });
}

// Zmiana kategorii w trakcie sesji (prośba autora 2026-11-22): nowy poziom Intimacy dla modelu
// od następnej wiadomości. Kategoria ponad uprawnienia = 403 `rating_not_allowed` (NSFW tylko
// 18+ i model lokalny, gość zawsze Safe), nigdy ciche obniżenie.

const bodySchema = z.object({ rating: cardRatingSchema });

export async function PATCH(
  request: Request,
  { params }: RouteContext<"/api/sessions/[id]/rating">,
): Promise<Response> {
  const { id } = await params;
  const result = await sessionFromRequest(request, id);
  if ("error" in result) return result.error;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const { session, owner } = result;
  if (!ratingAllowed(parsed.data.rating, session.maxRating)) {
    return apiError("rating_not_allowed", 403);
  }
  await setSessionIntimacy(session, intimacyForRating(parsed.data.rating));
  const updated = await loadSession(id, owner);
  if (!updated) return apiError("not_found", 404);
  const { rating, requestedRating, maxRating } = updated;
  return Response.json({ rating, requestedRating, maxRating });
}
