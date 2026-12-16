import { z } from "zod";
import { requireUserRequest } from "@/lib/auth/require";
import { apiError } from "@/lib/http/responses";
import { idSchema, lorebookErrorResponse } from "@/lib/lorebooks/http";
import { entryFieldsSchema } from "@/lib/lorebooks/schema";
import { deleteEntry, updateEntry } from "@/lib/lorebooks/store";
import { getViewer } from "@/lib/viewer";

// Edycja ręczna wpisu, kolejność, rozstrzygnięcie `pending` albo usunięcie. Tylko właściciel
// albo admin; wpis z innego lorebooka = 404.

const patchSchema = z
  .object({
    fields: entryFieldsSchema.optional(),
    displayIndex: z.number().int().min(0).max(10_000).optional(),
    action: z.enum(["accept_pending", "dismiss_pending"]).optional(),
  })
  .refine((b) => b.fields || b.displayIndex !== undefined || b.action);

export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/lorebooks/[id]/entries/[entryId]">,
): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  const params = await ctx.params;
  const id = idSchema.safeParse(params.id);
  const entryId = idSchema.safeParse(params.entryId);
  if (!id.success || !entryId.success) return apiError("not_found", 404);
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const result = await updateEntry(await getViewer(), id.data, entryId.data, parsed.data);
  if (!result.ok) return lorebookErrorResponse(result.error);
  return Response.json({ entry: result.value });
}

export async function DELETE(
  request: Request,
  ctx: RouteContext<"/api/lorebooks/[id]/entries/[entryId]">,
): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  const params = await ctx.params;
  const id = idSchema.safeParse(params.id);
  const entryId = idSchema.safeParse(params.entryId);
  if (!id.success || !entryId.success) return apiError("not_found", 404);
  if (!(await deleteEntry(await getViewer(), id.data, entryId.data))) {
    return apiError("not_found", 404);
  }
  return new Response(null, { status: 204 });
}
