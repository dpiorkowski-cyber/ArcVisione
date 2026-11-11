import { z } from "zod";

export const recipeParameterSchema = z.object({
  key: z.string().regex(/^\w+$/),
  input_type: z.literal("string"),
  requirement: z.enum(["user_prompt", "optional", "required"]),
  description: z.string(),
  default: z.string().optional(),
});

export const recipeSchema = z.object({
  version: z.string().min(1),
  title: z.string().min(1),
  description: z.string(),
  instructions: z.string().min(1),
  prompt: z.string().min(1),
  activities: z.array(z.string().min(1)).default([]),
  parameters: z.array(recipeParameterSchema).default([]),
});

export type Recipe = z.infer<typeof recipeSchema>;
export type RecipeParameter = z.infer<typeof recipeParameterSchema>;

/** Tryby kreatora w URL (`/create/[mode]`) i ich klucze w bazie (`CreatorSession.recipeKey`). */
export const creatorModes = ["full", "quick", "first-message"] as const;
export const creatorModeSchema = z.enum(creatorModes);
export type CreatorMode = z.infer<typeof creatorModeSchema>;

export const recipeKeySchema = z.enum(["builder", "quick", "first-message"]);
export type RecipeKey = z.infer<typeof recipeKeySchema>;

export const modeToRecipeKey: Record<CreatorMode, RecipeKey> = {
  full: "builder",
  quick: "quick",
  "first-message": "first-message",
};

export const recipeFiles: Record<RecipeKey, string> = {
  builder: "sillytavern-character-card-builder.yaml",
  quick: "sillytavern-character-card-quick.yaml",
  "first-message": "sillytavern-first-message-builder.yaml",
};
