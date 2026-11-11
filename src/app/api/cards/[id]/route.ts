import { z } from "zod";
import { getEditableCard, softDeleteCard, updateCard } from "@/lib/cards/store";
import { cardFieldsSchema } from "@/lib/cards/schema";
import { apiError, rejectForeignOrigin } from "@/lib/http/responses";
import { getViewer } from "@/lib/viewer";

// Edycja i usunięcie karty. Uprawnienia wyłącznie z visibility.ts (canEditCard):
// gość tylko z tej samej przeglądarki i przed upływem guestEditUntil.

const bodySchema = z.object({ card: cardFieldsSchema });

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
  const fields = parsed.data.card;
  if (!fields.name.trim() || !fields.description.trim()) return apiError("invalid_input", 400);

  await updateCard(id, fields);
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
