import { z } from "zod";
import { requireAdminRequest } from "@/lib/auth/require";
import { apiError } from "@/lib/http/responses";
import {
  RECIPE_YAML_MAX,
  recipeSourceForAdmin,
  resetRecipeOverride,
  saveRecipeOverride,
} from "@/lib/recipes/admin";
import { recipeKeySchema } from "@/lib/recipes/schema";

// Recipe w panelu admina: odczyt (YAML bieżący i z pliku), zapis nadpisania (walidacja schematu
// i parametrów), DELETE = powrót do pliku. Plik w recipes/ nigdy nie jest zmieniany.

const bodySchema = z.object({ yaml: z.string().min(1).max(RECIPE_YAML_MAX) });

async function keyFrom(params: Promise<{ key: string }>) {
  return recipeKeySchema.safeParse((await params).key);
}

export async function GET(
  request: Request,
  { params }: RouteContext<"/api/admin/recipes/[key]">,
): Promise<Response> {
  const auth = await requireAdminRequest(request);
  if ("error" in auth) return auth.error;
  const key = await keyFrom(params);
  if (!key.success) return apiError("not_found", 404);
  return Response.json(await recipeSourceForAdmin(key.data));
}

export async function PUT(
  request: Request,
  { params }: RouteContext<"/api/admin/recipes/[key]">,
): Promise<Response> {
  const auth = await requireAdminRequest(request);
  if ("error" in auth) return auth.error;
  const key = await keyFrom(params);
  if (!key.success) return apiError("not_found", 404);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);

  const result = await saveRecipeOverride(key.data, parsed.data.yaml, auth.admin.id);
  if (!result.ok) {
    // Opis błędu walidacji (YAML / schemat / parametry) - bez danych użytkowników.
    return Response.json(
      { error: "invalid_recipe", detail: result.error.slice(0, 2000) },
      { status: 400 },
    );
  }
  return Response.json(await recipeSourceForAdmin(key.data));
}

export async function DELETE(
  request: Request,
  { params }: RouteContext<"/api/admin/recipes/[key]">,
): Promise<Response> {
  const auth = await requireAdminRequest(request);
  if ("error" in auth) return auth.error;
  const key = await keyFrom(params);
  if (!key.success) return apiError("not_found", 404);
  await resetRecipeOverride(key.data);
  return Response.json(await recipeSourceForAdmin(key.data));
}
