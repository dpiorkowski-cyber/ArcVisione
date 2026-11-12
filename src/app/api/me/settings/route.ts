import { requireUserRequest } from "@/lib/auth/require";
import { settingsUpdateSchema, updateSettings } from "@/lib/auth/settings";
import { apiError } from "@/lib/http/responses";

/** Zmiana ustawień własnego konta (język UI, +18 z potwierdzeniem pełnoletności, NSFW). */
export async function PATCH(request: Request): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;

  const parsed = settingsUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);

  const result = await updateSettings(auth.user.id, parsed.data);
  if (!result.ok) {
    return result.error === "not_found"
      ? apiError("not_found", 404)
      : apiError("invalid_input", 400);
  }
  const { locale, showAdult, showNsfw } = result;
  return Response.json({ locale, showAdult, showNsfw });
}
