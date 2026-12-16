import type { CardFields } from "./schema";

// Character Card V2 (spec: chara_card_v2). Pola V1 zdublowane na górnym
// poziomie dla starszych importerów.

export interface ExportMeta {
  creator: string;
  characterVersion: string;
  /** Identyfikatory źródła: karta w bazie (Faza 3+) i/lub sesja kreatora. */
  cardId?: string;
  sessionId?: string;
  recipe: string | null;
  recipeVersion: string | null;
  /** Daty karty do V3 (`creation_date`, `modification_date`); brak = pole pominięte. */
  createdAt?: Date;
  updatedAt?: Date;
}

export interface CharacterCardV2 {
  spec: "chara_card_v2";
  spec_version: "2.0";
  name: string;
  description: string;
  personality: string;
  scenario: string;
  first_mes: string;
  mes_example: string;
  tags: string[];
  data: {
    name: string;
    description: string;
    personality: string;
    scenario: string;
    first_mes: string;
    mes_example: string;
    creator_notes: string;
    system_prompt: string;
    post_history_instructions: string;
    alternate_greetings: string[];
    tags: string[];
    creator: string;
    character_version: string;
    extensions: Record<string, unknown>;
    /** Lorebook główny (Open World, K5). */
    character_book?: CharacterBookV2;
  };
}

/** `character_book` V2 (spec + klucze ST w `extensions` wpisów, docs/OPEN-WORLD.md). */
export interface CharacterBookV2 {
  name?: string;
  description?: string;
  scan_depth?: number;
  token_budget?: number;
  recursive_scanning?: boolean;
  extensions: Record<string, unknown>;
  entries: CharacterBookEntryV2[];
}

export interface CharacterBookEntryV2 {
  id: number;
  keys: string[];
  secondary_keys: string[];
  name: string;
  comment: string;
  content: string;
  constant: boolean;
  selective: boolean;
  insertion_order: number;
  enabled: boolean;
  position: "before_char" | "after_char";
  case_sensitive?: boolean;
  extensions: Record<string, unknown>;
}

export const CREATOR_NOTES = "Created with ArcVisione";
export const GUEST_CREATOR = "ArcVisione guest";

/** Warianty startu bez pustych (kolejność zachowana). */
export function cleanGreetings(greetings: readonly string[] | undefined): string[] {
  return (greetings ?? []).map((g) => g.trim()).filter(Boolean);
}

export function buildCardV2(
  card: CardFields,
  meta: ExportMeta,
  characterBook?: CharacterBookV2,
): CharacterCardV2 {
  const name = card.name.trim();
  const description = card.description.trim();
  const firstMes = card.firstMessage.trim();
  const tags = card.tags.map((t) => t.trim()).filter(Boolean);
  const systemPrompt = card.systemPrompt?.trim() ?? "";
  const postHistory = card.postHistory?.trim() ?? "";
  return {
    spec: "chara_card_v2",
    spec_version: "2.0",
    name,
    description,
    personality: "",
    scenario: "",
    first_mes: firstMes,
    mes_example: "",
    tags,
    data: {
      name,
      description,
      personality: "",
      scenario: "",
      first_mes: firstMes,
      mes_example: "",
      creator_notes: CREATOR_NOTES,
      system_prompt: systemPrompt,
      post_history_instructions: postHistory,
      alternate_greetings: cleanGreetings(card.alternateGreetings),
      tags,
      creator: meta.creator,
      character_version: meta.characterVersion,
      ...(characterBook ? { character_book: characterBook } : {}),
      extensions: {
        arcvisione: {
          ...(meta.cardId ? { cardId: meta.cardId } : {}),
          ...(meta.sessionId ? { sessionId: meta.sessionId } : {}),
          recipe: meta.recipe,
          recipeVersion: meta.recipeVersion,
        },
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Character Card V3 (spec: chara_card_v3, Faza 5.2 M2). Te same dane co V2 plus pola V3;
// w PNG chunk `ccv3` obok `chara` (V2), jak w eksporcie SillyTavern.
// ---------------------------------------------------------------------------

export interface CharacterBookEntryV3 extends CharacterBookEntryV2 {
  /** V3: klucze jako wyrażenia regularne. ST rozpoznaje `/wzorzec/flagi` sam. */
  use_regex: boolean;
}

export interface CharacterBookV3 extends Omit<CharacterBookV2, "entries"> {
  entries: CharacterBookEntryV3[];
}

export interface CharacterCardV3 {
  spec: "chara_card_v3";
  spec_version: "3.0";
  data: Omit<CharacterCardV2["data"], "character_book"> & {
    character_book?: CharacterBookV3;
    assets: { type: string; uri: string; name: string; ext: string }[];
    group_only_greetings: string[];
    creation_date?: number;
    modification_date?: number;
  };
}

const REGEX_KEY = /^\/[\s\S]+\/[a-z]*$/;

function toBookV3(book: CharacterBookV2): CharacterBookV3 {
  return {
    ...book,
    entries: book.entries.map((entry) => ({
      ...entry,
      use_regex: [...entry.keys, ...entry.secondary_keys].some((k) => REGEX_KEY.test(k)),
    })),
  };
}

function unixSeconds(date: Date | undefined): number | undefined {
  return date ? Math.floor(date.getTime() / 1000) : undefined;
}

export function buildCardV3(
  card: CardFields,
  meta: ExportMeta,
  characterBook?: CharacterBookV2,
): CharacterCardV3 {
  // Bez lorebooka: V2 nie dostaje go tutaj, V3 ma własny (z `use_regex`).
  const { data } = buildCardV2(card, meta);
  const created = unixSeconds(meta.createdAt);
  const modified = unixSeconds(meta.updatedAt);
  return {
    spec: "chara_card_v3",
    spec_version: "3.0",
    data: {
      ...(data as Omit<typeof data, "character_book">),
      ...(characterBook ? { character_book: toBookV3(characterBook) } : {}),
      // Obraz karty to sam PNG (`ccdefault:`); w JSON-ie ST bierze obraz domyślny.
      assets: [{ type: "icon", uri: "ccdefault:", name: "main", ext: "png" }],
      group_only_greetings: [],
      ...(created !== undefined ? { creation_date: created } : {}),
      ...(modified !== undefined ? { modification_date: modified } : {}),
    },
  };
}

/** Bezpieczna nazwa pliku do pobrania (litery Unicode zostają). */
export function exportFileName(name: string, ext: "png" | "json"): string {
  const base =
    name
      .normalize("NFC")
      .replace(/[^\p{L}\p{N} _-]+/gu, "")
      .trim()
      .replace(/\s+/g, "_")
      .slice(0, 60) || "character";
  return `${base}.${ext}`;
}
