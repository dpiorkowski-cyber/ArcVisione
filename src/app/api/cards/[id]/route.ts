import { z } from "zod";
import {
  cardVisibilitySchema,
  getEditableCard,
  softDeleteCard,
  updateCard,
  updateCardSettings,
} from "@/lib/cards/store";
import { storedFieldsSchema } from "@/lib/cards/schema";
import { apiError, rejectForeignOrigin } from "@/lib/http/responses";
import { getViewer } from "@/lib/viewer";

// Edycja i usunięcie karty. Uprawnienia wyłącznie z visibility.ts (canEditCard):
// gość tylko z tej samej przeglądarki i przed upływem guestEditUntil.
// Widoczność i flaga NSFW: cardSettingsPermissions (zalogowany autor / admin).

const bodySchema = z
  .object({
    card: storedFieldsSchema.optional(),
    visibility: cardVisibilitySchema.optional(),
    nsfw: z.boolean().optional(),
  })
  .refine((b) => b.card || b.visibility || b.nsfw !== undefined);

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
  const { card: fields, visibility, nsfw } = parsed.data;
  if (fields && (!fields.name.trim() || !fields.description.trim())) {
    return apiError("invalid_input", 400);
  }
  if ((visibility && !card.canChange.visibility) || (nsfw !== undefined && !card.canChange.nsfw)) {
    return apiError("not_found", 404);
  }

  if (fields) await updateCard(id, fields);
  if (visibility || nsfw !== undefined) await updateCardSettings(id, { visibility, nsfw });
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
