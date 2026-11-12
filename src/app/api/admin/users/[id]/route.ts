import { z } from "zod";
import { adminUserActionSchema, changeUserStatus } from "@/lib/auth/admin";
import { requireAdminRequest } from "@/lib/auth/require";
import { apiError } from "@/lib/http/responses";

const bodySchema = z.object({ action: adminUserActionSchema });

/** Akceptuj / odrzuć / zablokuj / odblokuj konto. */
export async function PATCH(
  request: Request,
  { params }: RouteContext<"/api/admin/users/[id]">,
): Promise<Response> {
  const auth = await requireAdminRequest(request);
  if ("error" in auth) return auth.error;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);

  const { id } = await params;
  const result = await changeUserStatus(auth.admin.id, id, parsed.data.action);
  if (!result.ok) {
    return result.error === "not_found" ? apiError("not_found", 404) : apiError("conflict", 409);
  }
  return Response.json({ status: result.status });
}
