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
export const creatorModes = [
  "full",
  "quick",
  "small",
  "first-message",
  "compress",
  "modify",
  "persona",
  // Open World RPG (docs/OPEN-WORLD.md): karta świata z lorebookiem.
  "world",
  "world-quick",
] as const;
export const creatorModeSchema = z.enum(creatorModes);
export type CreatorMode = z.infer<typeof creatorModeSchema>;

export const recipeKeySchema = z.enum([
  "builder",
  "quick",
  "minimal",
  "first-message",
  "compressor",
  "modifier",
  "persona",
  "world",
  "world-quick",
  // Generator wpisów lorebooka (K11): bez sesji kreatora, wołany z edytora lorebooka.
  "lorebook-generator",
]);
export type RecipeKey = z.infer<typeof recipeKeySchema>;

export const modeToRecipeKey: Record<CreatorMode, RecipeKey> = {
  full: "builder",
  quick: "quick",
  small: "minimal",
  "first-message": "first-message",
  compress: "compressor",
  modify: "modifier",
  persona: "persona",
  world: "world",
  "world-quick": "world-quick",
};

export const recipeFiles: Record<RecipeKey, string> = {
  builder: "sillytavern-character-card-builder.yaml",
  quick: "sillytavern-character-card-quick.yaml",
  minimal: "sillytavern-character-card-minimal.yaml",
  "first-message": "sillytavern-first-message-builder.yaml",
  compressor: "sillytavern-character-card-compressor.yaml",
  modifier: "sillytavern-character-card-modifier.yaml",
  persona: "sillytavern-persona-builder.yaml",
  world: "sillytavern-world-card-builder.yaml",
  "world-quick": "sillytavern-world-card-quick.yaml",
  "lorebook-generator": "lorebook-entry-generator.yaml",
};

/** Klucze tekstów trybu w słowniku `Modes` (wspólne dla /create i /create/[mode]). */
export const modeMessageKeys = {
  full: "full",
  quick: "quick",
  small: "small",
  "first-message": "firstMessage",
  compress: "compress",
  modify: "modify",
  persona: "persona",
  world: "world",
  "world-quick": "worldQuick",
} as const satisfies Record<CreatorMode, string>;

/** Grupy trybów na stronie Pracowni (`/create`). Ręczny kreator / import jest w grupie `new`. */
export const modeGroups = {
  new: ["full", "quick", "small"],
  existing: ["modify", "first-message", "compress"],
  persona: ["persona"],
  world: ["world", "world-quick"],
} as const satisfies Record<string, readonly CreatorMode[]>;

/** Tryby pracujące na istniejącej karcie (wklejonej albo wybranej z Moich kart / galerii). */
export const sourceCardModes: ReadonlySet<CreatorMode> = new Set([
  "first-message",
  "compress",
  "modify",
  // Persona: karta opcjonalna (persona dopasowana do postaci), koncept wysyłany razem z nią.
  "persona",
]);

/** Tryby kreatora świata (karta `WORLD` z lorebookiem, D9). */
export const worldModes: ReadonlySet<CreatorMode> = new Set(["world", "world-quick"]);
export const worldRecipeKeys: ReadonlySet<RecipeKey> = new Set(["world", "world-quick"]);
export const isWorldMode = (mode: CreatorMode) => worldModes.has(mode);
export const isWorldRecipe = (key: RecipeKey) => worldRecipeKeys.has(key);

/**
 * Rozmiar karty z recipe (Faza 4.1): minimal i compressor = SMALL, builder / quick = BIG.
 * First Message Builder i modyfikator nie mają własnego rozmiaru (null): karta zachowuje
 * rozmiar źródła (wklejona karta: BIG).
 */
export function recipeCardSize(key: RecipeKey): "BIG" | "SMALL" | null {
  if (key === "minimal" || key === "compressor") return "SMALL";
  // Persona Creator nie tworzy karty (zapis w „Moich personach”).
  return key === "first-message" || key === "modifier" || key === "persona" ? null : "BIG";
}
