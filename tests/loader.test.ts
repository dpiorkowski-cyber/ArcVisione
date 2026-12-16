import { describe, expect, it } from "vitest";
import { getRecipe, parseRecipe } from "@/lib/recipes/loader";
import { recipeKeySchema } from "@/lib/recipes/schema";

describe("loader recipe", () => {
  it.each(recipeKeySchema.options)("wczytuje i waliduje recipe %s", (key) => {
    const recipe = getRecipe(key);
    expect(recipe.version).toMatch(/^\d+\.\d+\.\d+$/);
    // Persona: koncept opcjonalny (bez niego model zaczyna od pytań). Generator wpisów: polecenie
    // opcjonalne, resztę parametrów wypełnia aplikacja.
    expect(recipe.parameters.some((p) => p.requirement === "user_prompt")).toBe(
      key !== "persona" && key !== "lorebook-generator",
    );
    expect(recipe.activities.length).toBeGreaterThan(0);
  });

  it("wersje recipe porównywane liczbowo (ostrzeżenie o starszym nadpisaniu w panelu)", async () => {
    const { isNewerVersion } = await import("@/lib/recipes/admin");
    expect(isNewerVersion("1.10.0", "1.9.2")).toBe(true);
    expect(isNewerVersion("1.9.0", "1.8.9")).toBe(true);
    expect(isNewerVersion("1.8.9", "1.8.9")).toBe(false);
    expect(isNewerVersion("1.8.9", "1.9.0")).toBe(false);
    expect(isNewerVersion("2.0", "1.99.99")).toBe(true);
  });

  it("odrzuca YAML bez wymaganych pól", () => {
    expect(() => parseRecipe("title: X\n", "bad.yaml")).toThrow(/bad\.yaml/);
  });
});
