import { z } from "zod";
import { entryFieldsSchema, LOREBOOK_LIMITS } from "@/lib/lorebooks/schema";
import { SCENE_HEADER_MAX, sceneVariantSchema } from "./scene-header";

// Szkic karty w kreatorze (CreatorSession.draft). Bez importów serwerowych:
// używany także w komponentach klienckich.

export const CARD_LIMITS = {
  name: 100,
  description: 50_000,
  firstMessage: 20_000,
  tags: 20,
  tag: 40,
  imagePrompt: 4_000,
  /** `alternate_greetings` (warianty startu, D4). */
  alternateGreetings: 10,
  /** Karta świata: `system_prompt` / `post_history_instructions` (D3), twarde limity znaków. */
  systemPrompt: 4_000,
  postHistory: 1_200,
} as const;

/**
 * Persona użytkownika do SillyTavern (Persona Creator albo propozycja na końcu kreatora karty).
 * Nigdy nie trafia do eksportu karty (eksport używa wyłącznie `cardFieldsSchema`).
 */
export const PERSONA_LIMITS = { name: 100, description: 8_000 } as const;
export const userPersonaSchema = z.object({
  name: z.string().max(PERSONA_LIMITS.name),
  description: z.string().max(PERSONA_LIMITS.description),
});
export type UserPersona = z.infer<typeof userPersonaSchema>;
export const emptyPersona = (): UserPersona => ({ name: "", description: "" });
export const hasPersona = (p: UserPersona | null | undefined): p is UserPersona =>
  Boolean(p && (p.name.trim() || p.description.trim()));

export const cardFieldsSchema = z.object({
  name: z.string().max(CARD_LIMITS.name),
  description: z.string().max(CARD_LIMITS.description),
  firstMessage: z.string().max(CARD_LIMITS.firstMessage),
  tags: z.array(z.string().trim().min(1).max(CARD_LIMITS.tag)).max(CARD_LIMITS.tags),
  /** Warianty First Message (`alternate_greetings`); brak = bez zmiany przy zapisie. */
  alternateGreetings: z
    .array(z.string().max(CARD_LIMITS.firstMessage))
    .max(CARD_LIMITS.alternateGreetings)
    .optional(),
  /** Tylko karta świata: rola narratora (`system_prompt`, z `{{original}}`). */
  systemPrompt: z.string().max(CARD_LIMITS.systemPrompt).optional(),
  /** Tylko karta świata: `post_history_instructions` (z `{{original}}`). */
  postHistory: z.string().max(CARD_LIMITS.postHistory).optional(),
});
export type CardFields = z.infer<typeof cardFieldsSchema>;

/**
 * Pola karty w ArcVisione: to, co trafia do SillyTavern (cardFieldsSchema), plus prompt
 * do generowania obrazu. imagePrompt NIE jest eksportowany (eksport używa cardFieldsSchema).
 */
export const draftFieldsSchema = cardFieldsSchema.extend({
  imagePrompt: z.string().max(CARD_LIMITS.imagePrompt),
});
export type DraftFields = z.infer<typeof draftFieldsSchema>;

/** Treść karty przy zapisie/edycji: imagePrompt opcjonalny (brak = bez zmiany). */
export const storedFieldsSchema = cardFieldsSchema.extend({
  imagePrompt: z.string().max(CARD_LIMITS.imagePrompt).optional(),
  /** Znacznik sceny od modelu (brak = bez zmiany, null = usunięcie). */
  sceneHeaderModel: z.string().max(SCENE_HEADER_MAX).nullable().optional(),
  /** Propozycja persony usera (brak = bez zmiany, null = usunięcie). Nie w eksporcie. */
  userPersona: userPersonaSchema.nullable().optional(),
});

export const editableFields = [
  "name",
  "description",
  "firstMessage",
  "tags",
  "imagePrompt",
  // Kreator świata (D3, D4): narrator i warianty startu.
  "systemPrompt",
  "postHistory",
  "alternateGreetings",
] as const;
export type EditableField = (typeof editableFields)[number];

export const parseWarningSchema = z.enum([
  "no_blocks",
  "truncated",
  "continuation_merged",
  "partial_description",
  "macros_fixed",
  "edit_not_found",
  "blocks_omitted",
]);
export type ParseWarning = z.infer<typeof parseWarningSchema>;

/**
 * Wpis lorebooka w szkicu kreatora świata (D5). `key` = stały klucz w UI, `entryId` = wpis
 * lorebooka startowego (ustawia wyłącznie serwer), `edited` = poprawiony ręcznie (wersja modelu
 * trafia do `pending`), `uncertain` = tryb Fanowski, kanon do sprawdzenia.
 */
export const draftEntrySchema = z.object({
  key: z.string().min(1).max(40),
  entryId: z.string().max(64).nullable().default(null),
  fields: entryFieldsSchema,
  stExtra: z.record(z.string(), z.unknown()).default({}),
  edited: z.boolean().default(false),
  pending: entryFieldsSchema.nullable().default(null),
  uncertain: z.boolean().default(false),
});
export type DraftEntry = z.infer<typeof draftEntrySchema>;

export const draftLorebookSchema = z.object({
  entries: z.array(draftEntrySchema).max(LOREBOOK_LIMITS.entries),
  /** Lorebook startowy (własny, sprawdzony przez serwer): zapis karty go aktualizuje. */
  baseLorebookId: z.string().max(64).nullable(),
});
export type DraftLorebook = z.infer<typeof draftLorebookSchema>;

export const phaseStateSchema = z.enum(["ok", "draft", "todo", "skipped", "other"]);
export type PhaseState = z.infer<typeof phaseStateSchema>;

export const phaseStatusSchema = z.object({
  raw: z.string().max(1000),
  items: z.array(z.object({ label: z.string().max(100), state: phaseStateSchema })).max(30),
});
export type PhaseStatus = z.infer<typeof phaseStatusSchema>;

export const cardDraftSchema = cardFieldsSchema.extend({
  /** Starsze szkice nie mają tego pola. */
  imagePrompt: z.string().max(CARD_LIMITS.imagePrompt).default(""),
  /** Ustawiany wyłącznie przez serwer (upload obrazu). */
  imageKey: z
    .string()
    .regex(/^[a-f0-9]{32}$/)
    .nullable(),
  /**
   * First Message Builder: karta źródłowa (wybrana z "Moich kart" / galerii, sprawdzona
   * przez visibility.ts). Ustawiana wyłącznie przez serwer przy tworzeniu sesji.
   */
  sourceCardId: z.string().max(64).nullable().default(null),
  /**
   * Znacznik sceny (`scene-header.ts`): ostatnia wersja od modelu i wariant w First Message
   * (`fixed` = stała godzina, data i pogoda). Starsze szkice nie mają tego pola.
   */
  scene: z
    .object({
      model: z.string().max(SCENE_HEADER_MAX).nullable(),
      variant: sceneVariantSchema,
    })
    .default({ model: null, variant: "model" }),
  /** Pola poprawione ręcznie: parser ich nie nadpisuje. */
  edited: z.object({
    name: z.boolean(),
    description: z.boolean(),
    firstMessage: z.boolean(),
    tags: z.boolean(),
    imagePrompt: z.boolean().default(false),
    userPersona: z.boolean().default(false),
    systemPrompt: z.boolean().default(false),
    postHistory: z.boolean().default(false),
    alternateGreetings: z.boolean().default(false),
  }),
  /** Kreator świata: wpisy lorebooka (starsze szkice nie mają tego pola). */
  lorebook: draftLorebookSchema.default({ entries: [], baseLorebookId: null }),
  /** Persona usera od modelu (blok „User Persona”); starsze szkice nie mają tego pola. */
  userPersona: userPersonaSchema.default(emptyPersona),
  /** Wersja modelu, gdy persona była poprawiona ręcznie. */
  pendingPersona: userPersonaSchema.nullable().default(null),
  /** Wersje modelu dla pól poprawionych ręcznie (do „Zastąp wersją modelu”). */
  pending: draftFieldsSchema.partial(),
  /**
   * Ostatni Description od modelu (podstawa scalania sekcja po sekcji, `section-merge.ts`).
   * Starsze szkice nie mają tego pola.
   */
  descriptionModel: z.string().max(CARD_LIMITS.description).nullable().default(null),
  /** Propozycje modelu dla sekcji Description poprawionych ręcznie (osobno dla każdej). */
  pendingSections: z
    .array(
      z.object({
        key: z.string().max(80),
        title: z.string().max(80),
        text: z.string().max(CARD_LIMITS.description),
      }),
    )
    .max(40)
    .default([]),
  /** Indeks ostatniej przetworzonej wiadomości rozmowy (-1 = żadna). */
  parsedThrough: z.number().int().min(-1),
  tokenEstimate: z.number().int().nonnegative().nullable(),
  phaseStatus: phaseStatusSchema.nullable(),
  warnings: z.array(parseWarningSchema).max(10),
});
export type CardDraft = z.infer<typeof cardDraftSchema>;

export function emptyDraft(): CardDraft {
  return {
    name: "",
    description: "",
    firstMessage: "",
    tags: [],
    imagePrompt: "",
    imageKey: null,
    sourceCardId: null,
    scene: { model: null, variant: "model" },
    edited: {
      name: false,
      description: false,
      firstMessage: false,
      tags: false,
      imagePrompt: false,
      userPersona: false,
      systemPrompt: false,
      postHistory: false,
      alternateGreetings: false,
    },
    lorebook: { entries: [], baseLorebookId: null },
    userPersona: emptyPersona(),
    pendingPersona: null,
    pending: {},
    descriptionModel: null,
    pendingSections: [],
    parsedThrough: -1,
    tokenEstimate: null,
    phaseStatus: null,
    warnings: [],
  };
}
