import { requireUserRequest } from "@/lib/auth/require";
import { apiError } from "@/lib/http/responses";
import { idSchema, lorebookErrorResponse } from "@/lib/lorebooks/http";
import { syncFromSource } from "@/lib/lorebooks/store";
import { getViewer } from "@/lib/viewer";

// „Pobierz zmiany ze źródła” (D2b). Źródło niewidoczne / usunięte = 409 source_unavailable.

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/lorebooks/[id]/sync">,
): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return apiError("not_found", 404);
  const result = await syncFromSource(await getViewer(), id.data);
  if (!result.ok) return lorebookErrorResponse(result.error);
  return Response.json({ summary: result.value });
}
