import { z } from "zod";
import { requireUserRequest } from "@/lib/auth/require";
import { apiError } from "@/lib/http/responses";
import { deletePersona, personaInputSchema, updatePersona } from "@/lib/personas/store";
import { getViewer } from "@/lib/viewer";

// Zmiana / usunięcie persony: tylko właściciel; cudza albo nieistniejąca = 404.

const idSchema = z.string().min(1).max(64);

export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/personas/[id]">,
): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return apiError("not_found", 404);
  const parsed = personaInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const persona = await updatePersona(await getViewer(), id.data, parsed.data);
  if (!persona) return apiError("not_found", 404);
  return Response.json({ persona });
}

export async function DELETE(
  request: Request,
  ctx: RouteContext<"/api/personas/[id]">,
): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return apiError("not_found", 404);
  if (!(await deletePersona(await getViewer(), id.data))) return apiError("not_found", 404);
  return new Response(null, { status: 204 });
}
