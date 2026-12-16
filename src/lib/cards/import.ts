import { z } from "zod";
import { parseCharacterBook, type ImportedLorebook } from "@/lib/lorebooks/st-format";
import { extractCharaJson } from "./png";
import { CARD_LIMITS, type CardFields } from "./schema";

// Import karty do First Message Buildera: PNG z chunkiem `chara` albo JSON
// (Character Card V2 lub V1). Nic nie jest zapisywane - pola trafiają do formularza.

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const text = z.string().catch("");
const fieldsSchema = z.object({
  name: text,
  description: text,
  first_mes: text,
  tags: z.array(z.unknown()).catch([]),
  alternate_greetings: z.array(z.unknown()).catch([]),
  system_prompt: text,
  post_history_instructions: text,
});
// V2 i V3 (SillyTavern) trzymają pola w `data`; V1 na najwyższym poziomie.
const cardJsonSchema = z.union([
  z
    .object({ spec: z.enum(["chara_card_v2", "chara_card_v3"]), data: fieldsSchema })
    .transform((c) => c.data),
  fieldsSchema,
]);

export class ImportError extends Error {
  constructor(readonly code: "too_large" | "no_card" | "invalid") {
    super(code);
    this.name = "ImportError";
  }
}

/** JSON karty z pliku PNG (chunk `chara`) albo z pliku JSON. */
export function cardJsonFromFile(data: Buffer): string {
  if (data.length > MAX_IMPORT_BYTES) throw new ImportError("too_large");
  if (data.subarray(0, 8).equals(PNG_SIGNATURE)) {
    let json: string | null;
    try {
      json = extractCharaJson(data);
    } catch {
      throw new ImportError("invalid");
    }
    if (!json) throw new ImportError("no_card");
    return json;
  }
  return data.toString("utf8");
}

function cardJson(data: Buffer): unknown {
  try {
    return JSON.parse(cardJsonFromFile(data).replace(/^﻿/, ""));
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError("invalid");
  }
}

/**
 * Karta + jej lorebook (`character_book`, Open World K5). Lorebook null, gdy karta go nie ma
 * albo nie ma w nim użytecznych wpisów.
 */
export function parseImportedCardWithLorebook(data: Buffer): {
  card: CardFields;
  lorebook: ImportedLorebook | null;
} {
  const raw = cardJson(data);
  const card = cardFromJson(raw);
  const container = z.object({ data: z.object({ character_book: z.unknown() }) }).safeParse(raw);
  const book = container.success ? parseCharacterBook(container.data.data.character_book) : null;
  return { card, lorebook: book && book.entries.length ? book : null };
}

export function parseImportedCard(data: Buffer): CardFields {
  return cardFromJson(cardJson(data));
}

function cardFromJson(raw: unknown): CardFields {
  const parsed = cardJsonSchema.safeParse(raw);
  if (!parsed.success) throw new ImportError("invalid");
  const card = parsed.data;
  if (!card.description.trim()) throw new ImportError("no_card");

  const tags = card.tags
    .filter((t): t is string => typeof t === "string")
    .map((t) => t.trim().slice(0, CARD_LIMITS.tag))
    .filter(Boolean)
    .slice(0, CARD_LIMITS.tags);
  const alternateGreetings = card.alternate_greetings
    .filter((g): g is string => typeof g === "string" && g.trim() !== "")
    .map((g) => g.slice(0, CARD_LIMITS.firstMessage))
    .slice(0, CARD_LIMITS.alternateGreetings);
  const systemPrompt = card.system_prompt.slice(0, CARD_LIMITS.systemPrompt);
  const postHistory = card.post_history_instructions.slice(0, CARD_LIMITS.postHistory);
  // Pola opcjonalne tylko, gdy niepuste. Instrukcje narratora są zachowane przy imporcie, ale
  // zapisywane wyłącznie dla karty świata (store.ts).
  return {
    name: card.name.trim().slice(0, CARD_LIMITS.name),
    description: card.description.slice(0, CARD_LIMITS.description),
    firstMessage: card.first_mes.slice(0, CARD_LIMITS.firstMessage),
    tags,
    ...(alternateGreetings.length ? { alternateGreetings } : {}),
    ...(systemPrompt.trim() ? { systemPrompt } : {}),
    ...(postHistory.trim() ? { postHistory } : {}),
  };
}
