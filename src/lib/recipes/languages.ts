import { z } from "zod";

// Języki rozmowy i karty dostępne w formularzu. `value` trafia do modelu
// (parametry chat_language / card_language w recipe), `label` to nazwa własna języka.
export const recipeLanguages = [
  { value: "Polish", label: "Polski" },
  { value: "English", label: "English" },
] as const;

export type RecipeLanguage = (typeof recipeLanguages)[number]["value"];

export const recipeLanguageSchema = z.enum(["Polish", "English"]);
