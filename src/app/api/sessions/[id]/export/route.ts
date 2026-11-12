import { z } from "zod";
import { cardDownloadResponse } from "@/lib/cards/download";
import { GUEST_CREATOR } from "@/lib/cards/export";
import { cardFieldsSchema } from "@/lib/cards/schema";
import { apiError } from "@/lib/http/responses";
import { sessionFromRequest } from "@/lib/sessions/access";
import { getCurrentUser } from "@/lib/viewer";

// Pobranie karty z aktualnych pól edytora, przed zapisem w galerii.
// Nic nie jest zapisywane na serwerze. Obraz bierzemy ze szkicu sesji.

const bodySchema = z.object({
  format: z.enum(["png", "json"]),
  card: cardFieldsSchema,
});

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/sessions/[id]/export">,
): Promise<Response> {
  const { id } = await params;
  const result = await sessionFromRequest(request, id);
  if ("error" in result) return result.error;
  const { session, owner } = result;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const { format, card } = parsed.data;
  if (!card.name.trim() || !card.description.trim()) return apiError("invalid_input", 400);

  return cardDownloadResponse(format, card, session.draft.imageKey, {
    creator:
      owner.kind === "user" ? ((await getCurrentUser())?.username ?? GUEST_CREATOR) : GUEST_CREATOR,
    characterVersion: "1",
    sessionId: session.id,
    recipe: session.recipeKey,
    recipeVersion: session.recipeVersion,
  });
}
