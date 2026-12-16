import { z } from "zod";
import { requireUserRequest } from "@/lib/auth/require";
import { apiError } from "@/lib/http/responses";
import { providerErrorResponse, verifyKeyAndModel } from "@/lib/providers/api";
import {
  connectionForUse,
  deleteConnection,
  getConnection,
  updateConnection,
} from "@/lib/providers/store";
import {
  connectionKeySchema,
  connectionLabelSchema,
  connectionModelSchema,
} from "@/lib/providers/types";

const idSchema = z.string().min(1).max(64);

const patchSchema = z
  .object({
    label: connectionLabelSchema.optional(),
    model: connectionModelSchema.optional(),
    key: connectionKeySchema.optional(),
  })
  .refine((v) => v.label !== undefined || v.model !== undefined || v.key !== undefined);

/** Zmiana etykiety / modelu / klucza. Nowy klucz albo model = ponowny test u providera. */
export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/me/providers/[id]">,
): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return apiError("not_found", 404);

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const input = parsed.data;

  try {
    const current = await getConnection(auth.user.id, id.data);
    if (!current) return apiError("not_found", 404);
    let contextLength: number | null | undefined;
    if (input.key !== undefined || (input.model !== undefined && input.model !== current.model)) {
      // Stary klucz odszyfrowywany tylko, gdy użytkownik nie podał nowego.
      const key = input.key ?? (await connectionForUse(auth.user.id, id.data))?.key;
      if (!key) return apiError("not_found", 404);
      const check = await verifyKeyAndModel(current.type, key, input.model ?? current.model);
      if (!check.ok) return check.response;
      contextLength = check.contextLength;
    }
    const connection = await updateConnection(auth.user.id, id.data, { ...input, contextLength });
    if (!connection) return apiError("not_found", 404);
    return Response.json({ connection });
  } catch (err) {
    return providerErrorResponse(err);
  }
}

export async function DELETE(
  request: Request,
  ctx: RouteContext<"/api/me/providers/[id]">,
): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return apiError("not_found", 404);
  if (!(await deleteConnection(auth.user.id, id.data))) return apiError("not_found", 404);
  return new Response(null, { status: 204 });
}
