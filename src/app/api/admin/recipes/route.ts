import { requireAdminRequest } from "@/lib/auth/require";
import { listRecipesForAdmin } from "@/lib/recipes/admin";

/** Lista recipe: wersja bieżąca i z pliku, czy nadpisane przez admina. */
export async function GET(request: Request): Promise<Response> {
  const auth = await requireAdminRequest(request);
  if ("error" in auth) return auth.error;
  return Response.json({ recipes: await listRecipesForAdmin() });
}
