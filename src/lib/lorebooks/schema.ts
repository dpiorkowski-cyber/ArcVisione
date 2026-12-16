import { z } from "zod";
import { cardRatingSchema } from "@/lib/cards/rating";

// Lorebooki (World Info SillyTavern), docs/OPEN-WORLD.md. Bez importów serwerowych: używane
// także w UI.

/** Twarde limity (zod) - ochrona przed nadużyciem, nie wskazówki redakcyjne. */
export const LOREBOOK_LIMITS = {
  name: 100,
  description: 4_000,
  entries: 300,
  entryName: 100,
  content: 8_000,
  keys: 20,
  key: 100,
} as const;

/**
 * Progi miękkie (ostrzeżenia w edytorze, decyzja D8a). Tokeny liczone przez `countTokens`
 * (tokenizer Lemonade) albo szacunkowo poza modelem lokalnym.
 */
export const LOREBOOK_SOFT = {
  descriptionTokens: 1200,
  systemPromptTokens: { min: 150, max: 250 },
  postHistoryTokens: 60,
  firstMessageTokens: { min: 150, max: 400 },
  startEntries: { min: 8, max: 25 },
  entryTokens: { min: 50, max: 150, warn: 250 },
  /** Wpis „Writing Style” (opis stylu prozy, zawsze w kontekście). */
  styleTokens: { min: 150, max: 300, warn: 350 },
  keys: { min: 2, max: 6 },
  constantEntries: 2,
} as const;

export const entryCategories = [
  "faction",
  "location",
  "npc",
  "rule",
  "rumor",
  // Writing Style (krok 4b, 2026-12-08): jeden na lorebook, zawsze w kontekście, @D głębokość 4.
  "style",
  "other",
] as const;
export const entryCategorySchema = z.enum(entryCategories);
export type EntryCategory = z.infer<typeof entryCategorySchema>;

/** Pozycja ST wpisu stylu: 4 = @D (w historii czatu, domyślna głębokość 4, rola system). */
export const STYLE_ENTRY_POSITION = 4;

/** Kategorie z domyślnym sticky 3 (D8e): wpis zostaje aktywny 3 wiadomości po wzmiance. */
export const STICKY_CATEGORIES: readonly EntryCategory[] = ["npc", "location"];
export const DEFAULT_STICKY = 3;

export function defaultStickyFor(category: EntryCategory): number | null {
  return STICKY_CATEGORIES.includes(category) ? DEFAULT_STICKY : null;
}

/** Nieznana wartość = other. */
export function parseEntryCategory(value: string | null | undefined): EntryCategory {
  const parsed = entryCategorySchema.safeParse(value);
  return parsed.success ? parsed.data : "other";
}

export const lorebookVisibilitySchema = z.enum(["PUBLIC", "PRIVATE"]);
export type LorebookVisibility = z.infer<typeof lorebookVisibilitySchema>;

/** Logika kluczy drugorzędnych ST: 0 AND ANY, 1 NOT ALL, 2 NOT ANY, 3 AND ALL. */
export const selectiveLogicSchema = z.number().int().min(0).max(3);

/** Pozycja wstawienia ST (0 przed opisem postaci, 1 po, 2-3 Author's Note, 4 @D, 5-6 przykłady, 7 outlet). */
export const entryPositionSchema = z.number().int().min(0).max(7);

const keySchema = z.string().trim().min(1).max(LOREBOOK_LIMITS.key);
export const keysSchema = z.array(keySchema).max(LOREBOOK_LIMITS.keys);

/** Pola wpisu edytowalne przez użytkownika (API, edytor, generatory). */
export const entryFieldsSchema = z.object({
  name: z.string().trim().max(LOREBOOK_LIMITS.entryName),
  category: entryCategorySchema,
  keys: keysSchema,
  secondaryKeys: keysSchema,
  selective: z.boolean(),
  selectiveLogic: selectiveLogicSchema,
  content: z.string().max(LOREBOOK_LIMITS.content),
  constant: z.boolean(),
  enabled: z.boolean(),
  position: entryPositionSchema,
  insertionOrder: z.number().int().min(-10_000).max(10_000),
  sticky: z.number().int().min(0).max(1000).nullable(),
  matchWholeWords: z.boolean().nullable(),
});
export type EntryFields = z.infer<typeof entryFieldsSchema>;

export function emptyEntry(category: EntryCategory = "other"): EntryFields {
  return {
    name: "",
    category,
    keys: [],
    secondaryKeys: [],
    selective: false,
    selectiveLogic: 0,
    content: "",
    // Styl pisania: zawsze w kontekście, @D (też przy ręcznym dodaniu w edytorze lorebooka).
    constant: category === "style",
    enabled: true,
    position: category === "style" ? STYLE_ENTRY_POSITION : 0,
    insertionOrder: 100,
    sticky: defaultStickyFor(category),
    matchWholeWords: null,
  };
}

/** Dane lorebooka edytowalne przez właściciela. */
export const lorebookMetaSchema = z.object({
  name: z.string().trim().min(1).max(LOREBOOK_LIMITS.name),
  description: z.string().max(LOREBOOK_LIMITS.description),
  visibility: lorebookVisibilitySchema,
  rating: cardRatingSchema,
});
export type LorebookMeta = z.infer<typeof lorebookMetaSchema>;

/** Bezpieczny odczyt listy kluczy z kolumny JSON (uszkodzona wartość = pusta lista). */
export function parseKeyList(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const value: unknown = JSON.parse(json);
    const parsed = z.array(z.string()).safeParse(value);
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

/** Bezpieczny odczyt obiektu JSON (`stExtra`, `pending`); uszkodzona wartość = null. */
export function parseJsonObject(json: string | null | undefined): Record<string, unknown> | null {
  if (!json) return null;
  try {
    const value: unknown = JSON.parse(json);
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
