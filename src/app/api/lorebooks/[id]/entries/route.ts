import { requireUserRequest } from "@/lib/auth/require";
import { apiError } from "@/lib/http/responses";
import { idSchema, lorebookErrorResponse } from "@/lib/lorebooks/http";
import { entryFieldsSchema } from "@/lib/lorebooks/schema";
import { createEntry } from "@/lib/lorebooks/store";
import { getViewer } from "@/lib/viewer";

// Nowy wpis dodany ręcznie (oznaczony jako edytowany: model go nie nadpisze). Tylko właściciel
// albo admin (canEditLorebook).

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/lorebooks/[id]/entries">,
): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return apiError("not_found", 404);
  const parsed = entryFieldsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const result = await createEntry(await getViewer(), id.data, parsed.data, "user");
  if (!result.ok) return lorebookErrorResponse(result.error);
  return Response.json({ entry: result.value }, { status: 201 });
}
