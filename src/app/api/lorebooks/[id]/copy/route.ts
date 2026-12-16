import { requireUserRequest } from "@/lib/auth/require";
import { apiError } from "@/lib/http/responses";
import { idSchema, lorebookErrorResponse } from "@/lib/lorebooks/http";
import { copyLorebook } from "@/lib/lorebooks/store";
import { getViewer } from "@/lib/viewer";

// Kopia widocznego lorebooka z atrybucją (D2b): nowy prywatny lorebook zalogowanego użytkownika.

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/lorebooks/[id]/copy">,
): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return apiError("not_found", 404);
  const result = await copyLorebook(await getViewer(), id.data);
  if (!result.ok) return lorebookErrorResponse(result.error);
  return Response.json({ id: result.value.id }, { status: 201 });
}
