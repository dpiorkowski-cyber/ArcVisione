import { z } from "zod";
import { cardVisibilitySchema, saveSessionCard } from "@/lib/cards/store";
import { cardFieldsSchema } from "@/lib/cards/schema";
import { env } from "@/lib/env";
import { apiError } from "@/lib/http/responses";
import { consumeRateLimit } from "@/lib/ratelimit";
import { ownerSubject, sessionFromRequest } from "@/lib/sessions/access";

// Zapis karty z kreatora. Gość: zawsze PUBLIC i bez NSFW (wymuszone na serwerze),
// edycja przez GUEST_EDIT_HOURS z tej samej przeglądarki. Zalogowany: PUBLIC / PRIVATE,
// flaga NSFW automatycznie z sesji (`nsfw: on` przy włączonym 18+). Sesja zostaje zamknięta.

const bodySchema = z.object({
  card: cardFieldsSchema,
  visibility: cardVisibilitySchema.default("PUBLIC"),
});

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
  const { card, visibility } = parsed.data;
  if (!card.name.trim() || !card.description.trim()) return apiError("invalid_input", 400);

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
      owner:
        owner.kind === "guest"
          ? { kind: "guest", guestId: owner.guestId, editHours: config.GUEST_EDIT_HOURS }
          : { kind: "user", userId: owner.userId, visibility, nsfw: session.nsfw },
    },
    card,
  );
  return Response.json({ id: cardId }, { status: 201 });
}
