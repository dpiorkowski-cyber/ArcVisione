import { describe, expect, it } from "vitest";
import { getRecipe, parseRecipe } from "@/lib/recipes/loader";
import { recipeKeySchema } from "@/lib/recipes/schema";

describe("loader recipe", () => {
  it.each(recipeKeySchema.options)("wczytuje i waliduje recipe %s", (key) => {
    const recipe = getRecipe(key);
    expect(recipe.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(recipe.parameters.some((p) => p.requirement === "user_prompt")).toBe(true);
    expect(recipe.activities.length).toBeGreaterThan(0);
  });

  it("odrzuca YAML bez wymaganych pól", () => {
    expect(() => parseRecipe("title: X\n", "bad.yaml")).toThrow(/bad\.yaml/);
  });
});
