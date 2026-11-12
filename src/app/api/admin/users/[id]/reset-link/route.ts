import { requireAdminRequest } from "@/lib/auth/require";
import { createPasswordResetToken, RESET_TOKEN_TTL_SECONDS } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { apiError } from "@/lib/http/responses";

/**
 * Generuje jednorazowy token resetu hasła (ważny 24 h). Admin przekazuje link
 * użytkownikowi poza aplikacją; ścieżkę strony z tokenem składa UI.
 */
export async function POST(
  request: Request,
  { params }: RouteContext<"/api/admin/users/[id]/reset-link">,
): Promise<Response> {
  const auth = await requireAdminRequest(request);
  if ("error" in auth) return auth.error;

  const { id } = await params;
  const user = await db.user.findUnique({ where: { id }, select: { id: true } });
  if (!user) return apiError("not_found", 404);

  const token = await createPasswordResetToken(user.id);
  return Response.json(
    { token, expiresInSeconds: RESET_TOKEN_TTL_SECONDS },
    { headers: { "Cache-Control": "no-store" } },
  );
}
