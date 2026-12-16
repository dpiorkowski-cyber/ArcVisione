import { z } from "zod";
import { requireUserRequest } from "@/lib/auth/require";
import { apiError } from "@/lib/http/responses";
import { idSchema, lorebookErrorResponse } from "@/lib/lorebooks/http";
import { setCardLorebook } from "@/lib/lorebooks/store";
import { getViewer } from "@/lib/viewer";

// Lorebook główny karty (null = odpięcie). Karta i lorebook muszą być edytowalne przez
// oglądającego; kategoria karty >= kategoria lorebooka, inaczej 403 rating_not_allowed.

const bodySchema = z.object({ lorebookId: idSchema.nullable() });

export async function PUT(
  request: Request,
  ctx: RouteContext<"/api/cards/[id]/lorebook">,
): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return apiError("not_found", 404);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const result = await setCardLorebook(await getViewer(), id.data, parsed.data.lorebookId);
  if (!result.ok) return lorebookErrorResponse(result.error);
  return new Response(null, { status: 204 });
}
