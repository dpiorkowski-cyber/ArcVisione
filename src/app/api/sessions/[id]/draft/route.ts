import { cardDraftSchema, type CardDraft } from "@/lib/cards/schema";
import { apiError } from "@/lib/http/responses";
import { sessionFromRequest } from "@/lib/sessions/access";
import { updateDraft } from "@/lib/sessions/store";

// Zapis szkicu karty z panelu edytora. imageKey ustawia wyłącznie upload obrazu,
// sourceCardId wyłącznie serwer przy tworzeniu sesji. Kreator świata: lorebook startowy
// (`baseLorebookId`) i powiązania wpisów z bazą (`entryId`) też ustawia tylko serwer.
const bodySchema = cardDraftSchema.omit({ imageKey: true, sourceCardId: true });

/** `entryId` tylko z bieżącego szkicu na serwerze; inaczej wpis traktowany jako nowy. */
function serverLorebook(next: CardDraft["lorebook"], current: CardDraft["lorebook"]) {
  const known = new Set(current.entries.map((e) => e.entryId).filter((id) => id !== null));
  return {
    baseLorebookId: current.baseLorebookId,
    entries: next.entries.map((e) => ({
      ...e,
      entryId: e.entryId && known.has(e.entryId) ? e.entryId : null,
    })),
  };
}

export async function PUT(
  request: Request,
  { params }: RouteContext<"/api/sessions/[id]/draft">,
): Promise<Response> {
  const { id } = await params;
  const result = await sessionFromRequest(request, id);
  if ("error" in result) return result.error;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const parsedThrough = Math.min(parsed.data.parsedThrough, result.session.messages.length - 1);

  await updateDraft(id, (current) => ({
    ...parsed.data,
    parsedThrough,
    imageKey: current.imageKey,
    sourceCardId: current.sourceCardId,
    lorebook: serverLorebook(parsed.data.lorebook, current.lorebook),
  }));
  return new Response(null, { status: 204 });
}
