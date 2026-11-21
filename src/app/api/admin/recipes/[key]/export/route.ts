import { requireAdminRequest } from "@/lib/auth/require";
import { apiError } from "@/lib/http/responses";
import { recipeFileName, recipeSourceForAdmin } from "@/lib/recipes/admin";
import { recipeKeySchema } from "@/lib/recipes/schema";

/** Eksport bieżącego recipe (nadpisanie admina albo plik) jako plik YAML. */
export async function GET(
  request: Request,
  { params }: RouteContext<"/api/admin/recipes/[key]/export">,
): Promise<Response> {
  const auth = await requireAdminRequest(request);
  if ("error" in auth) return auth.error;
  const key = recipeKeySchema.safeParse((await params).key);
  if (!key.success) return apiError("not_found", 404);

  const { yaml } = await recipeSourceForAdmin(key.data);
  return new Response(yaml, {
    headers: {
      "Content-Type": "application/x-yaml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${recipeFileName(key.data)}"`,
      "Cache-Control": "no-store",
    },
  });
}
