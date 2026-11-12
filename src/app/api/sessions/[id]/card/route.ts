import { z } from "zod";
import {
  cardIsNsfw,
  cardVisibilitySchema,
  getEditableCard,
  saveSessionCard,
  saveSessionToCard,
} from "@/lib/cards/store";
import { storedFieldsSchema } from "@/lib/cards/schema";
import { env } from "@/lib/env";
import { apiError } from "@/lib/http/responses";
import { consumeRateLimit } from "@/lib/ratelimit";
import { ownerSubject, sessionFromRequest } from "@/lib/sessions/access";
import { getViewer } from "@/lib/viewer";

// Zapis karty z kreatora. Gość: zawsze PUBLIC i bez NSFW (wymuszone na serwerze),
// edycja przez GUEST_EDIT_HOURS z tej samej przeglądarki. Zalogowany: PUBLIC / PRIVATE,
// flaga NSFW automatycznie z sesji (`nsfw: on` przy włączonym 18+). Sesja zostaje zamknięta.
// First Message Builder na karcie źródłowej: własna edytowalna karta jest aktualizowana,
// cudza zapisuje się jako fork (dziedziczy NSFW źródła; gość nie zrobi forka karty NSFW).

const bodySchema = z.object({
  card: storedFieldsSchema,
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

  const sourceId = session.draft.sourceCardId;
  if (sourceId) {
    const editable = await getEditableCard(await getViewer(), sourceId);
    if (editable) {
      // FM Builder: pusty prompt obrazu w szkicu nie kasuje promptu istniejącej karty.
      const imagePrompt = card.imagePrompt?.trim() ? card.imagePrompt : undefined;
      await saveSessionToCard(session.id, editable.id, { ...card, imagePrompt });
      return Response.json({ id: editable.id }, { status: 200 });
    }
  }
  const sourceNsfw = sourceId ? await cardIsNsfw(sourceId) : false;
  if (sourceNsfw && owner.kind === "guest") return apiError("not_found", 404);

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
      owner:
        owner.kind === "guest"
          ? { kind: "guest", guestId: owner.guestId, editHours: config.GUEST_EDIT_HOURS }
          : { kind: "user", userId: owner.userId, visibility, nsfw: session.nsfw || sourceNsfw },
    },
    card,
  );
  return Response.json({ id: cardId }, { status: 201 });
}
