import { apiError, rejectForeignOrigin } from "@/lib/http/responses";
import { getCurrentUser, type CurrentUser } from "@/lib/viewer";

/** Początek endpointów admina: Origin (dla zmian stanu) + rola ADMIN. 404 dla pozostałych. */
export async function requireAdminRequest(
  request: Request,
): Promise<{ admin: CurrentUser } | { error: Response }> {
  if (request.method !== "GET") {
    const forbidden = rejectForeignOrigin(request);
    if (forbidden) return { error: forbidden };
  }
  const user = await getCurrentUser();
  if (!user || user.role !== "ADMIN") return { error: apiError("not_found", 404) };
  return { admin: user };
}

/** Początek endpointów zalogowanego użytkownika: Origin + aktywna sesja. */
export async function requireUserRequest(
  request: Request,
): Promise<{ user: CurrentUser } | { error: Response }> {
  if (request.method !== "GET") {
    const forbidden = rejectForeignOrigin(request);
    if (forbidden) return { error: forbidden };
  }
  const user = await getCurrentUser();
  if (!user) return { error: apiError("unauthorized", 401) };
  return { user };
}
