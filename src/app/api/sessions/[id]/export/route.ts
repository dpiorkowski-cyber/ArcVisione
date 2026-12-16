import { z } from "zod";
import { cardDownloadResponse, EXPORT_FORMATS } from "@/lib/cards/download";
import { GUEST_CREATOR } from "@/lib/cards/export";
import { cardFieldsSchema } from "@/lib/cards/schema";
import { apiError } from "@/lib/http/responses";
import { toCharacterBook } from "@/lib/lorebooks/st-format";
import { isWorldRecipe } from "@/lib/recipes/schema";
import { sessionFromRequest } from "@/lib/sessions/access";
import { getCurrentUser } from "@/lib/viewer";

// Pobranie karty z aktualnych pól edytora, przed zapisem w galerii.
// Nic nie jest zapisywane na serwerze. Obraz bierzemy ze szkicu sesji.
// Kreator świata: wpisy lorebooka ze szkicu na serwerze jako `character_book` (warianty startu
// i narrator przychodzą w polach karty).

const bodySchema = z.object({
  format: z.enum(EXPORT_FORMATS),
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

  const world = isWorldRecipe(session.recipeKey);
  const entries = session.draft.lorebook.entries.filter((e) => e.fields.content.trim());
  const book =
    world && entries.length > 0
      ? toCharacterBook(
          { name: card.name.trim(), description: "" },
          entries.map((e) => ({ ...e.fields, stExtra: e.stExtra })),
        )
      : undefined;
  const exported = world ? card : { ...card, systemPrompt: undefined, postHistory: undefined };

  return cardDownloadResponse(
    format,
    exported,
    session.draft.imageKey,
    {
      creator:
        owner.kind === "user"
          ? ((await getCurrentUser())?.username ?? GUEST_CREATOR)
          : GUEST_CREATOR,
      characterVersion: "1",
      sessionId: session.id,
      recipe: session.recipeKey,
      recipeVersion: session.recipeVersion,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    book,
  );
}
