import { z } from "zod";
import { requireUserRequest } from "@/lib/auth/require";
import { apiError } from "@/lib/http/responses";
import { idSchema, lorebookErrorResponse } from "@/lib/lorebooks/http";
import { entryFieldsSchema } from "@/lib/lorebooks/schema";
import { createEntry } from "@/lib/lorebooks/store";
import { getViewer } from "@/lib/viewer";

// Nowy wpis dodany ręcznie (oznaczony jako edytowany: model go nie nadpisze) albo propozycja
// generatora przyjęta przez użytkownika (`origin: "model"`). Tylko właściciel albo admin
// (canEditLorebook).

const bodySchema = entryFieldsSchema.extend({
  origin: z.enum(["user", "model"]).optional(),
  uncertain: z.boolean().optional(),
});

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/lorebooks/[id]/entries">,
): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return apiError("not_found", 404);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const { origin, uncertain, ...fields } = parsed.data;
  const result = await createEntry(
    await getViewer(),
    id.data,
    fields,
    origin ?? "user",
    uncertain ?? false,
  );
  if (!result.ok) return lorebookErrorResponse(result.error);
  return Response.json({ entry: result.value }, { status: 201 });
}
