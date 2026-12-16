import { z } from "zod";
import { requireUserRequest } from "@/lib/auth/require";
import { apiError } from "@/lib/http/responses";
import { lorebookErrorResponse } from "@/lib/lorebooks/http";
import { lorebookMetaSchema } from "@/lib/lorebooks/schema";
import { createLorebook, listMyLorebooks, listPublicLorebooks } from "@/lib/lorebooks/store";
import { getViewer } from "@/lib/viewer";

// GET: własne lorebooki (zalogowany) albo `?scope=public` - publiczne w granicach kategorii
// oglądającego (także gość). POST: nowy pusty lorebook (tylko zalogowany).

const querySchema = z.object({
  scope: z.enum(["mine", "public"]).default("mine"),
  q: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).optional(),
});

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const query = querySchema.safeParse(Object.fromEntries(url.searchParams));
  if (!query.success) return apiError("invalid_input", 400);
  if (query.data.scope === "public") {
    return Response.json(await listPublicLorebooks(await getViewer(), query.data));
  }
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  return Response.json({ items: await listMyLorebooks(await getViewer()) });
}

export async function POST(request: Request): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  const parsed = lorebookMetaSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const result = await createLorebook(await getViewer(), parsed.data);
  if (!result.ok) return lorebookErrorResponse(result.error);
  return Response.json({ id: result.value.id }, { status: 201 });
}
