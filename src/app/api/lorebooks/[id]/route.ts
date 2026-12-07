import { requireUserRequest } from "@/lib/auth/require";
import { apiError } from "@/lib/http/responses";
import { idSchema, lorebookErrorResponse } from "@/lib/lorebooks/http";
import { lorebookMetaSchema } from "@/lib/lorebooks/schema";
import { deleteLorebook, getVisibleLorebook, updateLorebookMeta } from "@/lib/lorebooks/store";
import { getViewer } from "@/lib/viewer";

// GET: lorebook widoczny dla oglądającego (visibility.ts), inaczej 404.
// PATCH / DELETE: właściciel albo admin (canEditLorebook); kategoria ponad uprawnienia albo
// ponad kategorię podpiętych kart = 403 rating_not_allowed.

const patchSchema = lorebookMetaSchema
  .partial()
  .refine((b) => Object.values(b).some((v) => v !== undefined));

export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/lorebooks/[id]">,
): Promise<Response> {
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return apiError("not_found", 404);
  const book = await getVisibleLorebook(await getViewer(), id.data);
  if (!book) return apiError("not_found", 404);
  return Response.json({ lorebook: book });
}

export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/lorebooks/[id]">,
): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return apiError("not_found", 404);
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const result = await updateLorebookMeta(await getViewer(), id.data, parsed.data);
  if (!result.ok) return lorebookErrorResponse(result.error);
  return new Response(null, { status: 204 });
}

export async function DELETE(
  request: Request,
  ctx: RouteContext<"/api/lorebooks/[id]">,
): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return apiError("not_found", 404);
  if (!(await deleteLorebook(await getViewer(), id.data))) return apiError("not_found", 404);
  return new Response(null, { status: 204 });
}
