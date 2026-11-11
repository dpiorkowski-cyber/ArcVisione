import { readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { recipeFiles, recipeSchema, type Recipe, type RecipeKey } from "./schema";

// Recipe w recipes/*.yaml są źródłem prawdy. Wczytywane raz na proces.

const RECIPES_DIR = path.join(process.cwd(), "recipes");

export function parseRecipe(source: string, fileName: string): Recipe {
  const result = recipeSchema.safeParse(parse(source));
  if (!result.success) {
    throw new Error(`Niepoprawny recipe ${fileName}: ${result.error.message}`);
  }
  return result.data;
}

let cache: Map<RecipeKey, Recipe> | undefined;

function loadAll(): Map<RecipeKey, Recipe> {
  const map = new Map<RecipeKey, Recipe>();
  for (const [key, file] of Object.entries(recipeFiles) as [RecipeKey, string][]) {
    map.set(key, parseRecipe(readFileSync(path.join(RECIPES_DIR, file), "utf8"), file));
  }
  return map;
}

export function getRecipe(key: RecipeKey): Recipe {
  cache ??= loadAll();
  const recipe = cache.get(key);
  if (!recipe) throw new Error(`Brak recipe: ${key}`);
  return recipe;
}
