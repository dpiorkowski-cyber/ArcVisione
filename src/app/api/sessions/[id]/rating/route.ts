import { sessionFromRequest } from "@/lib/sessions/access";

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
