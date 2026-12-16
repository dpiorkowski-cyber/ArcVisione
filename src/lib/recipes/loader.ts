import { readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { db } from "@/lib/db";
import { ensureSettings } from "@/lib/settings";
import { recipeFiles, recipeSchema, type Recipe, type RecipeKey } from "./schema";

// Recipe w recipes/*.yaml są wersją bazową. Admin może je nadpisać w panelu (tabela
// RecipeOverride); nadpisanie trzymane w pamięci procesu (`ensureRuntimeConfig`, odświeżane
// po zapisie), więc `getRecipe` zostaje synchroniczne. Pliki wczytywane raz na proces.

const RECIPES_DIR = path.join(process.cwd(), "recipes");

export function parseRecipe(source: string, fileName: string): Recipe {
  const result = recipeSchema.safeParse(parse(source));
  if (!result.success) {
    throw new Error(`Niepoprawny recipe ${fileName}: ${result.error.message}`);
  }
  return result.data;
}

let cache: Map<RecipeKey, Recipe> | undefined;
let overrides: Map<RecipeKey, Recipe> = new Map();
let overridesLoaded = false;

function loadAll(): Map<RecipeKey, Recipe> {
  const map = new Map<RecipeKey, Recipe>();
  for (const [key, file] of Object.entries(recipeFiles) as [RecipeKey, string][]) {
    map.set(key, parseRecipe(fileRecipeSource(key), file));
  }
  return map;
}

/** Recipe z pliku (bez nadpisania admina). */
export function fileRecipe(key: RecipeKey): Recipe {
  cache ??= loadAll();
  const recipe = cache.get(key);
  if (!recipe) throw new Error(`Brak recipe: ${key}`);
  return recipe;
}

export function fileRecipeSource(key: RecipeKey): string {
  return readFileSync(path.join(RECIPES_DIR, recipeFiles[key]), "utf8");
}

export function getRecipe(key: RecipeKey): Recipe {
  return overrides.get(key) ?? fileRecipe(key);
}

/**
 * Sprawdza recipe admina: poprawny schemat i wszystkie parametry z pliku (kod aplikacji
 * podstawia je po kluczach - usunięcie np. `concept` zepsułoby kreator). Zwraca recipe albo opis
 * błędu.
 */
export function validateOverride(
  key: RecipeKey,
  yaml: string,
): { ok: true; recipe: Recipe } | { ok: false; error: string } {
  let recipe: Recipe;
  try {
    recipe = parseRecipe(yaml, recipeFiles[key]);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  const keys = new Set(recipe.parameters.map((p) => p.key));
  const missing = fileRecipe(key)
    .parameters.map((p) => p.key)
    .filter((k) => !keys.has(k));
  if (missing.length) return { ok: false, error: `Brak parametrów: ${missing.join(", ")}` };
  return { ok: true, recipe };
}

export async function reloadRecipeOverrides(): Promise<void> {
  const rows = await db.recipeOverride.findMany();
  const next = new Map<RecipeKey, Recipe>();
  for (const row of rows) {
    if (!(row.key in recipeFiles)) continue;
    const key = row.key as RecipeKey;
    const checked = validateOverride(key, row.yaml);
    // Niepoprawne nadpisanie (np. po zmianie parametrów w pliku): wersja z pliku.
    if (checked.ok) next.set(key, checked.recipe);
    else console.error(`[recipes] pominięto nadpisanie ${key}: ${checked.error.slice(0, 200)}`);
  }
  overrides = next;
  overridesLoaded = true;
}

/** Nadpisania recipe i ustawienia modelu z panelu admina w pamięci procesu. */
export async function ensureRuntimeConfig(): Promise<void> {
  await Promise.all([overridesLoaded ? undefined : reloadRecipeOverrides(), ensureSettings()]);
}
