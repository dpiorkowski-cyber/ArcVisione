import { db } from "@/lib/db";
import {
  fileRecipe,
  fileRecipeSource,
  getRecipe,
  reloadRecipeOverrides,
  validateOverride,
} from "./loader";
import { recipeFiles, recipeKeySchema, type RecipeKey } from "./schema";

// Panel admina: recipe (pliki + nadpisania w bazie). Uprawnienia sprawdza wołający
// (`requireAdminRequest`).

export const RECIPE_YAML_MAX = 200_000;

export interface RecipeListItem {
  key: RecipeKey;
  title: string;
  version: string;
  fileVersion: string;
  overridden: boolean;
  /** Nadpisanie z panelu starsze niż plik (np. po aktualizacji aplikacji): zmiany z pliku nie działają. */
  fileNewer: boolean;
  updatedAt: string | null;
}

/** Porównanie wersji „X.Y.Z” liczbowo (1.10.0 > 1.9.2). */
export function isNewerVersion(candidate: string, than: string): boolean {
  const a = candidate.split(".").map((p) => Number.parseInt(p, 10) || 0);
  const b = than.split(".").map((p) => Number.parseInt(p, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff > 0;
  }
  return false;
}

export async function listRecipesForAdmin(): Promise<RecipeListItem[]> {
  await reloadRecipeOverrides();
  const rows = await db.recipeOverride.findMany({ select: { key: true, updatedAt: true } });
  return recipeKeySchema.options.map((key) => {
    const row = rows.find((r) => r.key === key);
    const current = getRecipe(key);
    const fileVersion = fileRecipe(key).version;
    return {
      key,
      title: current.title,
      version: current.version,
      fileVersion,
      overridden: Boolean(row),
      fileNewer: Boolean(row) && isNewerVersion(fileVersion, current.version),
      updatedAt: row?.updatedAt.toISOString() ?? null,
    };
  });
}

export async function recipeSourceForAdmin(
  key: RecipeKey,
): Promise<{ yaml: string; fileYaml: string; overridden: boolean }> {
  const row = await db.recipeOverride.findUnique({ where: { key } });
  const fileYaml = fileRecipeSource(key);
  return { yaml: row?.yaml ?? fileYaml, fileYaml, overridden: Boolean(row) };
}

export async function saveRecipeOverride(
  key: RecipeKey,
  yaml: string,
  adminId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const checked = validateOverride(key, yaml);
  if (!checked.ok) return checked;
  await db.recipeOverride.upsert({
    where: { key },
    create: { key, yaml, updatedById: adminId },
    update: { yaml, updatedById: adminId },
  });
  await reloadRecipeOverrides();
  return { ok: true };
}

export async function resetRecipeOverride(key: RecipeKey): Promise<void> {
  await db.recipeOverride.deleteMany({ where: { key } });
  await reloadRecipeOverrides();
}

export function recipeFileName(key: RecipeKey): string {
  return recipeFiles[key];
}
