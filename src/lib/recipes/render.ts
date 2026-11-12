import { intimacyForRating, minRating, ratingForIntimacy, type CardRating } from "@/lib/cards/rating";
import type { Recipe } from "./schema";

// Podstawia wyłącznie parametry zadeklarowane w recipe. Wszystko inne w {{ ... }}
// (w tym makra SillyTavern {{char}} i {{user}}) zostaje bez zmian.

const PLACEHOLDER = /\{\{\s*(\w+)\s*\}\}/g;

export type RecipeParams = Record<string, string | undefined>;

export interface RenderContext {
  /**
   * Najostrzejsza kategoria, jaką właściciel może tworzyć (Faza 4.1):
   * gość / bez +18: SAFE, +18: ADULT, +18 i NSFW na modelu lokalnym: NSFW.
   */
  maxRating: CardRating;
}

/** Wartości parametrów po uzupełnieniu domyślnych i przycięciu `nsfw` do uprawnień. */
export function resolveParams(
  recipe: Recipe,
  input: RecipeParams,
  ctx: RenderContext,
): Record<string, string> {
  const resolved: Record<string, string> = {};
  for (const param of recipe.parameters) {
    const given = input[param.key]?.trim();
    const value = given ? given : param.default;
    if (value === undefined) {
      throw new Error(`Brak wymaganego parametru: ${param.key}`);
    }
    resolved[param.key] = value;
  }
  if ("nsfw" in resolved) {
    // off / limited / on; nieznana wartość = off, wyższa niż dozwolona = przycięta w dół.
    const wanted = ratingForIntimacy(resolved.nsfw);
    resolved.nsfw = intimacyForRating(minRating(wanted, ctx.maxRating));
  }
  return resolved;
}

export function renderTemplate(template: string, params: Record<string, string>): string {
  return template.replace(PLACEHOLDER, (match, key: string) =>
    Object.hasOwn(params, key) ? params[key] : match,
  );
}

export interface RenderedRecipe {
  system: string;
  firstUserMessage: string;
  params: Record<string, string>;
}

export function renderRecipe(
  recipe: Recipe,
  input: RecipeParams,
  ctx: RenderContext,
): RenderedRecipe {
  const params = resolveParams(recipe, input, ctx);
  return {
    system: renderTemplate(recipe.instructions, params),
    firstUserMessage: renderTemplate(recipe.prompt, params),
    params,
  };
}
