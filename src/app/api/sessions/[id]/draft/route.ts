import { cardDraftSchema } from "@/lib/cards/schema";
import { apiError } from "@/lib/http/responses";
import { sessionFromRequest } from "@/lib/sessions/access";
import { updateDraft } from "@/lib/sessions/store";

// Zapis szkicu karty z panelu edytora. imageKey ustawia wyłącznie upload obrazu,
// sourceCardId wyłącznie serwer przy tworzeniu sesji.
const bodySchema = cardDraftSchema.omit({ imageKey: true, sourceCardId: true });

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
  }));
  return new Response(null, { status: 204 });
}
