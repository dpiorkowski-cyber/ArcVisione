import { z } from "zod";
import { saveGuestCard } from "@/lib/cards/store";
import { cardFieldsSchema } from "@/lib/cards/schema";
import { env } from "@/lib/env";
import { apiError } from "@/lib/http/responses";
import { consumeRateLimit } from "@/lib/ratelimit";
import { sessionFromRequest } from "@/lib/sessions/access";

// Zapis karty z kreatora. Gość: zawsze PUBLIC i bez NSFW (wymuszone na serwerze),
// edycja przez GUEST_EDIT_HOURS z tej samej przeglądarki. Sesja zostaje zamknięta.

const bodySchema = z.object({ card: cardFieldsSchema });

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/sessions/[id]/card">,
): Promise<Response> {
  const { id } = await params;
  const result = await sessionFromRequest(request, id);
  if ("error" in result) return result.error;
  const { session, owner } = result;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const { card } = parsed.data;
  if (!card.name.trim() || !card.description.trim()) return apiError("invalid_input", 400);

  const config = env();
  const allowed = await consumeRateLimit(
    `guest:${owner.guestId}`,
    "card_save",
    config.GUEST_CARD_SAVES_PER_DAY,
  );
  if (!allowed) return apiError("rate_limited", 429);

  const cardId = await saveGuestCard(
    {
      sessionId: session.id,
      guestId: owner.guestId,
      imageKey: session.draft.imageKey,
      recipeKey: session.recipeKey,
      recipeVersion: session.recipeVersion,
      editHours: config.GUEST_EDIT_HOURS,
    },
    card,
  );
  return Response.json({ id: cardId }, { status: 201 });
}
